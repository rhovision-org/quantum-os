//! Offline, single-validator fixture only. Built as an example inside the pinned Rholo checkout.
//! Only the fixture driver supplies the expected terms and identities. No HTTP client or node DB.
use clap::Parser;
use rchain_block_storage::block_store;
use rchain_casper::{
    api::block_api::ProposeHealth,
    block_random_seed::BlockRandomSeed,
    engine::recovery::RecoveryReplay,
    interpreter_util::{empty_state_hash_fixed, replay_block, ShardHealth},
    runtime_manager::RuntimeManager,
};
use rchain_comm::{
    discovery::node_discovery::NodeDiscovery,
    peer_node::{NodeIdentifier, PeerNode},
};
use rchain_crypto::hash::blake2b256_hash::Blake2b256Hash;
use rchain_models::{
    ast::Par,
    block::state_hash::StateHash,
    casper::protocol::{
        casper_message::{BlockMessage, ChainDomain, FinalizedFringe},
        deploy_service::RawBlock,
    },
    rholang::RhoType::{RhoDeployId, RhoList, RhoMap, RhoName, RhoString, RhoTupleN, RhoUri},
};
use rchain_node::{
    api::raw_block::reconstruct_block,
    configuration::{commandline::options::Options, Configuration},
    diagnostics::effects::MetricsRegistry,
    runtime::node_runtime::setup_shard,
};
use rchain_rholang::native_state::NativeSystemState;
use rchain_shared::{
    base16,
    log::{Log, NopLog},
    store_manager::InMemoryStoreManager,
};
use serde::Deserialize;
use serde_json::json;
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    sync::Arc,
};

struct Offline;
#[async_trait::async_trait]
impl NodeDiscovery for Offline {
    async fn discover(&self) {}
    fn peers(&self) -> Vec<PeerNode> {
        vec![]
    }
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Target {
    block_hash: String,
    deploy_id: String,
    term: String,
}
#[derive(Deserialize)]
struct Install {
    kind: String,
    uri: String,
    owner: String,
    target: Target,
}
#[derive(Deserialize)]
struct Fixture {
    genesis: String,
    blocks: Vec<RawBlock>,
    installs: [Install; 2],
    opening: Target,
    #[serde(rename = "expectedPost")]
    expected_post: String,
    expected: [String; 4],
}

async fn lookup(runtime: &RuntimeManager, root: &StateHash, uri: &str) -> Option<Par> {
    let fork = runtime
        .fork_play_runtime(Blake2b256Hash::from_byte_array(root.as_bytes()))
        .await
        .unwrap();
    NativeSystemState::new(fork.native_store())
        .registry_lookup(uri)
        .await
        .unwrap()
}

fn check_facets(value: &Par) {
    let mut names = BTreeSet::new();
    let mut keys = BTreeSet::new();
    for (k, v) in RhoMap::unapply(value).expect("registry map") {
        assert!(keys.insert(RhoString::unapply(k).unwrap().to_owned()));
        let [bundle] = v.bundles.as_slice() else {
            panic!("expected one bundle")
        };
        assert!(bundle.write_flag && !bundle.read_flag);
        assert!(names.insert(RhoName::unapply(&bundle.body).unwrap().id.clone()));
    }
    assert_eq!(
        keys,
        BTreeSet::from(["admin".into(), "read".into(), "self".into()])
    );
}

async fn result(
    runtime: &RuntimeManager,
    block: &BlockMessage,
    target: &Target,
) -> (Par, serde_json::Value) {
    assert_eq!(block.block_hash.to_hex(), target.block_hash);
    let [deploy] = block.state.deploys.as_slice() else {
        panic!("expected one fixture deploy")
    };
    assert_eq!(base16::encode(&deploy.deploy.sig), target.deploy_id);
    assert_eq!(deploy.deploy.data.term, target.term);
    assert!(
        !deploy.is_failed && deploy.system_deploy_error.is_none() && !deploy.deploy_log.is_empty()
    );
    let channel = RhoDeployId::apply(deploy.deploy.sig.clone());
    assert!(runtime
        .get_data(&block.pre_state_hash, &channel)
        .await
        .unwrap()
        .is_empty());
    let mut answers = runtime
        .get_data(&block.post_state_hash, &channel)
        .await
        .unwrap();
    assert_eq!(answers.len(), 1);
    (
        answers.pop().unwrap(),
        json!({"block":target.block_hash,"pre":base16::encode(block.pre_state_hash.as_bytes()),
        "post":base16::encode(block.post_state_hash.as_bytes()),"cost":deploy.cost.cost,"events":deploy.deploy_log.len()}),
    )
}

// Exercise the runtime below signature verification. Only the opening user deploy is
// replayed here. No block system deploys run, so the unused fringe arguments cannot
// affect this comparison. The full validator pass above remains mandatory.
async fn probe(
    runtime: &RuntimeManager,
    tip: &BlockMessage,
    mutation: &str,
) -> Result<Blake2b256Hash, rchain_casper::rholang::ReplayFailure> {
    use rchain_casper::runtime_replay::RuntimeReplayOps;
    use rchain_models::casper::protocol::casper_message::Event;
    use rchain_rholang::{runtime::ReplayCostCheck, system_processes::BlockData};

    let start = Blake2b256Hash::from_byte_array(tip.pre_state_hash.as_bytes());
    let fork = runtime.fork_replay_runtime(start).await.unwrap();
    assert_eq!(fork.replay_cost_check(), ReplayCostCheck::Enforce);
    let mut deploy = tip.state.deploys[0].clone();
    let comm = deploy
        .deploy_log
        .iter()
        .position(|e| matches!(e, Event::Comm(_)))
        .unwrap();
    let mut rng = BlockRandomSeed::random_generator_from_block(tip).unwrap();
    match mutation {
        "control" => {}
        "cost" => deploy.cost.cost += 1,
        "status" => deploy.is_failed = true,
        "rng" => rng = rng.split_byte(99),
        "remove" => {
            deploy.deploy_log.remove(comm);
        }
        "duplicate" => deploy.deploy_log.push(deploy.deploy_log[comm].clone()),
        _ => unreachable!(),
    }
    RuntimeReplayOps::new(&fork)
        .replay_compute_state(
            &start,
            &rng,
            &[deploy],
            &[],
            BlockData::from_block(tip),
            &start,
            &BTreeMap::new(),
            &BTreeSet::new(),
            true,
            runtime.genesis_pos(),
            &[],
        )
        .await
        .map(|(root, _)| root)
}

async fn controls(runtime: &RuntimeManager, tip: &BlockMessage) -> serde_json::Value {
    let control = probe(runtime, tip, "control")
        .await
        .expect("unmodified user replay");
    let mut results = BTreeMap::new();
    for case in ["cost", "status", "remove", "duplicate", "rng"] {
        let reason = match probe(runtime, tip, case).await {
            Err(e) => e.code(),
            Ok(root) if root != control => "different-user-root",
            Ok(_) => panic!("mutation reproduced the control: {case}"),
        };
        match case {
            "cost" => assert_eq!(reason, "replay-cost-mismatch"),
            "status" => assert_eq!(reason, "replay-status-mismatch"),
            _ => assert_ne!(reason, "internal-error", "inconclusive probe: {case}"),
        }
        results.insert(case, reason);
    }
    json!(results)
}

#[tokio::main(worker_threads = 2)]
async fn main() -> Result<(), String> {
    let input: Fixture = serde_json::from_slice(&fs::read("fixture.json").unwrap()).unwrap();
    assert!((4..=128).contains(&input.blocks.len()));
    let blocks: Vec<_> = input
        .blocks
        .iter()
        .map(reconstruct_block)
        .collect::<Result<_, _>>()?;
    let genesis = &blocks[0];
    let tip = blocks.last().unwrap();
    if input.genesis != genesis.block_hash.to_hex() {
        return Err("REFUSED wrong-genesis".into());
    }
    assert_eq!(tip.block_hash.to_hex(), input.opening.block_hash);
    let log: Arc<dyn Log> = Arc::new(NopLog);
    let (conf, _, _) = Configuration::build(&Options::parse())?;
    let spec = conf.casper.shards.primary();
    let parts = setup_shard(
        &conf,
        spec,
        0,
        &NodeIdentifier::new(vec![0xa0; 32]),
        Arc::new(tokio::sync::RwLock::new(Vec::new())),
        Arc::new(Offline),
        None,
        Arc::new(MetricsRegistry::new()),
        ProposeHealth::new(),
        ShardHealth::new(),
        log.as_ref(),
    )
    .await?;
    let runtime = parts.runtime_manager.clone();
    runtime.set_chain_domain(ChainDomain::from_genesis_hash(&genesis.block_hash))?;
    let store = block_store::create(&InMemoryStoreManager::default()).await?;
    let mut heights = BTreeMap::new();
    for (i, b) in blocks.iter().enumerate() {
        assert_eq!(i64::from(b.block_number), i as i64);
        if i > 0 {
            assert_eq!(b.justifications.as_slice(), &[blocks[i - 1].block_hash]);
        } else {
            assert!(b.justifications.is_empty());
        }
        heights.insert(i as i64, BTreeSet::from([b.block_hash]));
        store.put(&[(b.block_hash, b.clone())]).await?;
    }
    // RecoveryReplay stages height zero. Materialize and check it first in this empty store.
    let empty = empty_state_hash_fixed();
    assert_eq!(genesis.pre_state_hash.as_bytes(), empty.as_bytes());
    let fork = runtime.fork_replay_runtime(empty).await?;
    let rand = BlockRandomSeed::random_generator_from_block(genesis).unwrap();
    let root = replay_block(
        &runtime,
        &fork,
        genesis,
        &empty,
        &BTreeMap::new(),
        &BTreeSet::new(),
        &rand,
    )
    .await
    .map_err(|e| format!("genesis replay: {e:?}"))?;
    assert_eq!(root.as_bytes(), genesis.post_state_hash.as_bytes());
    let replay = RecoveryReplay {
        runtime: runtime.clone(),
        shard_id: spec.shard_id.to_string(),
        min_phlo_price: spec.genesis_block_data.min_phlo_price,
        max_number_of_parents: spec.genesis_block_data.max_number_of_parents,
        expected_genesis: Some(genesis.block_hash),
        anchor: Some(tip.block_hash),
        checkpoint_source: None,
        checkpoint_store: None,
    };
    let target = FinalizedFringe {
        hashes: vec![tip.block_hash],
        state_hash: tip.post_state_hash,
        ancestry: vec![],
    };
    let verified = replay.verify(&store, &heights, &target, &log).await?;
    assert_eq!(verified.derived_root(), tip.post_state_hash);
    if base16::encode(verified.derived_root().as_bytes()) != input.expected_post {
        return Err("REFUSED wrong-opening-root".into());
    }
    let mut installs = vec![];
    let mut previous = None;
    assert_ne!(input.installs[0].uri, input.installs[1].uri);
    for (install, kind) in input.installs.iter().zip(["Group", "Issue"]) {
        assert_eq!(install.kind, kind);
        let block = blocks[1..blocks.len() - 1]
            .iter()
            .find(|b| b.block_hash.to_hex() == install.target.block_hash)
            .unwrap();
        if block.state.deploys.len() != 1
            || block.state.deploys[0].deploy.data.term != install.target.term
        {
            return Err("REFUSED wrong-install-term".into());
        }
        let (answer, details) = result(&runtime, block, &install.target).await;
        let [tag, name, uri, owner] = RhoList::unapply(&answer).unwrap() else {
            panic!("install result")
        };
        assert_eq!(RhoString::unapply(tag), Some("installed"));
        assert_eq!(RhoString::unapply(name), Some(kind));
        assert_eq!(RhoString::unapply(owner), Some(install.owner.as_str()));
        let key = RhoUri::unapply(uri).unwrap();
        if key != install.uri {
            return Err("REFUSED wrong-registry-uri".into());
        }
        assert!(lookup(&runtime, &block.pre_state_hash, key).await.is_none());
        let value = lookup(&runtime, &block.post_state_hash, key)
            .await
            .expect("missing insertion");
        check_facets(&value);
        // Three correctly named capabilities are insufficient. A swapped facet or a
        // different contract's valid map must not match the installed value.
        let mut swapped = RhoMap::unapply(&value).unwrap().to_vec();
        let (first, rest) = swapped.split_at_mut(1);
        std::mem::swap(&mut first[0].1, &mut rest[0].1);
        let altered = RhoMap::apply(swapped);
        check_facets(&altered);
        if let Some(other) = &previous {
            assert_ne!(other, &value);
        }
        previous = Some(value.clone());
        for state in [&tip.pre_state_hash, &tip.post_state_hash] {
            let actual = lookup(&runtime, state, key).await.unwrap();
            assert_eq!(actual, value);
            assert_ne!(actual, altered);
        }
        installs.push(json!({"kind":kind,"uri":key,"deploy":details}));
    }
    let (answer, opening) = result(&runtime, tip, &input.opening).await;
    let tuple = RhoTupleN::unapply(&answer).unwrap();
    assert_eq!(tuple.len(), 4);
    for (p, s) in tuple.iter().zip(&input.expected) {
        if RhoString::unapply(p) != Some(s.as_str()) {
            return Err("REFUSED wrong-opening-result".into());
        }
    }
    assert_eq!(input.expected[0], "opened");
    let mutations = controls(&runtime, tip).await;
    let report = json!({"scope":"local disposable single-validator fixture","genesis":input.genesis,
        "userReplayProbes":mutations,"blocks":blocks.len(),"derivedRoot":base16::encode(verified.derived_root().as_bytes()),
        "installations":installs,"opening":opening,"result":input.expected,
        "finalityVerified":false,"electorateAtOpenVerified":false,"ratificationVerified":false});
    fs::write("replay.json", serde_json::to_vec_pretty(&report).unwrap()).unwrap();
    println!("PASS_DISPOSABLE_CHARTER_REPLAY");
    Ok(())
}
