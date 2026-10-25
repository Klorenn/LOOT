#![cfg(test)]
//! Factory + chest tests. The chest is deployed from its real wasm
//! (build first: `cd ../chest-one && stellar contract build`).
//! The Groth16 verifier is mocked but checks the public inputs the chest sends
//! (chestId + recipient), so "copied proof" behaviour is exercised for real.

use super::*;
use soroban_sdk::{
    contract as sdk_contract, contractimpl as sdk_contractimpl, symbol_short,
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    xdr::ToXdr,
    Address, Bytes, BytesN, Env, IntoVal, String, Vec,
};

mod chest_wasm {
    soroban_sdk::contractimport!(
        file = "../chest-one/target/wasm32v1-none/release/chestzk_chest_one.wasm"
    );
}
use chest_wasm::{Client as ChestC, Error as ChestErr, Proof};

const XLM: i128 = 10_000_000;
const DAY: u64 = 86_400;
const T0: u64 = 1_000_000;

#[sdk_contract]
pub struct MockVerifier;

#[sdk_contractimpl]
impl MockVerifier {
    /// Proof is "valid" only for (chest, recipient) it was generated for.
    pub fn expect(env: Env, chest_field: BytesN<32>, recipient_field: BytesN<32>) {
        env.storage().instance().set(&symbol_short!("chest"), &chest_field);
        env.storage().instance().set(&symbol_short!("rcpt"), &recipient_field);
    }
    pub fn verify_proof(env: Env, _proof: Proof, publics: Vec<BytesN<32>>) -> bool {
        let c: BytesN<32> = env.storage().instance().get(&symbol_short!("chest")).unwrap();
        let r: BytesN<32> = env.storage().instance().get(&symbol_short!("rcpt")).unwrap();
        publics.get(2).unwrap() == c && publics.get(3).unwrap() == r
    }
}

fn field(env: &Env, a: &Address) -> BytesN<32> {
    let xdr: Bytes = a.clone().to_xdr(env);
    let mut arr = env.crypto().sha256(&xdr).to_bytes().to_array();
    arr[0] = 0;
    BytesN::from_array(env, &arr)
}

struct S<'a> {
    env: Env,
    factory: ChestFactoryClient<'a>,
    factory_addr: Address,
    verifier: MockVerifierClient<'a>,
    token: TokenClient<'a>,
    creator: Address,
    treasury: Address,
    admin: Address,
}

fn setup<'a>() -> S<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = T0);
    let wasm_hash = env.deployer().upload_contract_wasm(chest_wasm::WASM);

    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let token = TokenClient::new(&env, &sac.address());
    let creator = Address::generate(&env);
    StellarAssetClient::new(&env, &sac.address()).mint(&creator, &(1_000 * XLM));

    let verifier_addr = env.register(MockVerifier, ());
    let treasury = Address::generate(&env);
    let admin = Address::generate(&env);
    let factory_addr = env.register(
        ChestFactory,
        (
            admin.clone(),
            treasury.clone(),
            wasm_hash,
            verifier_addr.clone(),
            sac.address(),
            5 * XLM,
            10u32,
            30u32,
        ),
    );
    S {
        factory: ChestFactoryClient::new(&env, &factory_addr),
        factory_addr,
        verifier: MockVerifierClient::new(&env, &verifier_addr),
        token,
        creator,
        treasury,
        admin,
        env,
    }
}

fn fp(env: &Env) -> BytesN<32> {
    BytesN::from_array(env, &[7u8; 32])
}
fn nul(env: &Env, n: u8) -> BytesN<32> {
    let mut a = [0u8; 32];
    a[31] = n;
    BytesN::from_array(env, &a)
}
fn proof(env: &Env) -> Proof {
    Proof {
        a: BytesN::from_array(env, &[0u8; 64]),
        b: BytesN::from_array(env, &[0u8; 128]),
        c: BytesN::from_array(env, &[0u8; 64]),
    }
}

fn new_chest<'a>(s: &'a S, amount: i128, slots: u32, days: u32) -> (Address, ChestC<'a>) {
    let q = String::from_str(&s.env, "Cuantos bits tiene un byte?");
    let addr = s
        .factory
        .create_chest(&s.creator, &q, &fp(&s.env), &amount, &slots, &days);
    let c = ChestC::new(&s.env, &addr);
    (addr, c)
}

/// Makes the mock verifier accept a proof for `recipient` on `chest`.
fn approve(s: &S, chest: &Address, recipient: &Address) {
    s.verifier
        .expect(&field(&s.env, chest), &field(&s.env, recipient));
}

fn advance(s: &S, secs: u64) {
    s.env.ledger().with_mut(|l| l.timestamp += secs);
}

/// Same compounded daily fee as the chest.
/// Prepaid reserve / fee for `days`: simple (not compounded), on the INITIAL prize.
fn fee_on(prize: i128, bps: i128, days: u32) -> i128 {
    prize * bps * (days as i128) / 10_000
}

/// Accounting invariant: chest token balance == prize_pool + fee_reserve,
/// and the factory never holds funds.
fn check_invariant(s: &S, addr: &Address, c: &ChestC) {
    let i = c.get_info();
    assert_eq!(s.token.balance(addr), i.prize_pool + i.fee_reserve);
    assert_eq!(c.balance(), i.prize_pool + i.fee_reserve);
    assert_eq!(s.token.balance(&s.factory_addr), 0);
}

#[test]
fn create_funds_chest_and_pays_creation_fee_to_treasury() {
    let s = setup();
    let (addr, c) = new_chest(&s, 10 * XLM, 3, 7);
    let reserve = fee_on(30 * XLM, 10, 7);
    assert_eq!(reserve, 2_100_000); // 0.21 XLM

    assert_eq!(s.token.balance(&addr), 30 * XLM + reserve);
    assert_eq!(s.token.balance(&s.treasury), 5 * XLM);
    assert_eq!(s.token.balance(&s.creator), 1_000 * XLM - 35 * XLM - reserve);
    assert_eq!(s.token.balance(&s.factory_addr), 0);

    let info = c.get_info();
    assert_eq!(info.creator, s.creator);
    assert_eq!(info.slots, 3);
    assert_eq!(info.amount_per_slot, 10 * XLM);
    assert_eq!(info.daily_fee_bps, 10);
    assert_eq!(info.expiry, T0 + 7 * DAY);
    assert_eq!(info.prize_pool, 30 * XLM);
    assert_eq!(info.fee_reserve, reserve);
    assert!(!info.closed);
    check_invariant(&s, &addr, &c);

    assert_eq!(s.factory.chest_count(), 1);
    let list = s.factory.list_chests(&0, &10);
    assert_eq!(list.len(), 1);
    assert_eq!(list.get(0).unwrap(), addr);
    let (addr2, _) = new_chest(&s, XLM, 1, 1);
    assert_ne!(addr, addr2);
    assert_eq!(s.factory.list_chests(&1, &10).len(), 1);
    assert_eq!(s.token.balance(&s.factory_addr), 0);
}

#[test]
fn valid_claim_pays_recipient() {
    let s = setup();
    let (addr, c) = new_chest(&s, 10 * XLM, 2, 7);
    let player = Address::generate(&s.env);
    approve(&s, &addr, &player);
    c.claim(&player, &nul(&s.env, 1), &proof(&s.env));
    assert_eq!(s.token.balance(&player), 10 * XLM);
    assert_eq!(c.get_info().claims, 1);
    assert_eq!(c.get_info().prize_pool, 10 * XLM);
    check_invariant(&s, &addr, &c);
}

#[test]
fn copied_proof_with_other_recipient_is_invalid() {
    let s = setup();
    let (addr, c) = new_chest(&s, 10 * XLM, 2, 7);
    let honest = Address::generate(&s.env);
    let thief = Address::generate(&s.env);
    approve(&s, &addr, &honest); // proof generated for `honest`
    let err = c
        .try_claim(&thief, &nul(&s.env, 1), &proof(&s.env))
        .unwrap_err()
        .unwrap();
    assert_eq!(err, ChestErr::InvalidProof);
    assert_eq!(s.token.balance(&thief), 0);
    assert_eq!(c.get_info().claims, 0);
}

#[test]
fn proof_for_another_chest_is_invalid() {
    let s = setup();
    let (a1, _c1) = new_chest(&s, 10 * XLM, 2, 7);
    let (_a2, c2) = new_chest(&s, 10 * XLM, 2, 7);
    let p = Address::generate(&s.env);
    approve(&s, &a1, &p);
    let err = c2
        .try_claim(&p, &nul(&s.env, 1), &proof(&s.env))
        .unwrap_err()
        .unwrap();
    assert_eq!(err, ChestErr::InvalidProof);
}

#[test]
fn repeated_nullifier_rejected() {
    let s = setup();
    let (addr, c) = new_chest(&s, 10 * XLM, 3, 7);
    let p = Address::generate(&s.env);
    approve(&s, &addr, &p);
    c.claim(&p, &nul(&s.env, 1), &proof(&s.env));
    let err = c
        .try_claim(&p, &nul(&s.env, 1), &proof(&s.env))
        .unwrap_err()
        .unwrap();
    assert_eq!(err, ChestErr::NullifierUsed);
}

#[test]
fn no_slots_left() {
    let s = setup();
    let (addr, c) = new_chest(&s, 10 * XLM, 1, 7);
    let p = Address::generate(&s.env);
    approve(&s, &addr, &p);
    c.claim(&p, &nul(&s.env, 1), &proof(&s.env));
    let err = c
        .try_claim(&p, &nul(&s.env, 2), &proof(&s.env))
        .unwrap_err()
        .unwrap();
    assert_eq!(err, ChestErr::SoldOut);
}

#[test]
fn close_refunds_unclaimed_prize_and_full_unused_reserve() {
    let s = setup();
    let (addr, c) = new_chest(&s, 10 * XLM, 3, 7);
    let reserve = fee_on(30 * XLM, 10, 7);
    let p = Address::generate(&s.env);
    approve(&s, &addr, &p);
    c.claim(&p, &nul(&s.env, 1), &proof(&s.env));
    let before = s.token.balance(&s.creator);
    let refund = c.close();
    assert_eq!(refund, 20 * XLM + reserve); // no day elapsed: nothing charged
    assert_eq!(s.token.balance(&s.creator), before + refund);
    assert_eq!(c.balance(), 0);
    assert!(c.get_info().closed);
    let err = c
        .try_claim(&p, &nul(&s.env, 2), &proof(&s.env))
        .unwrap_err()
        .unwrap();
    assert_eq!(err, ChestErr::ChestClosed);
    assert_eq!(c.try_close().unwrap_err().unwrap(), ChestErr::ChestClosed);
    assert_eq!(s.token.balance(&s.factory_addr), 0);
}

#[test]
fn early_close_refunds_unused_reserve() {
    let s = setup();
    let (_addr, c) = new_chest(&s, 10 * XLM, 10, 30);
    let prize = 100 * XLM;
    let reserve = fee_on(prize, 10, 30);
    let t_before = s.token.balance(&s.treasury);
    let creator_before = s.token.balance(&s.creator);
    advance(&s, 10 * DAY + 5);
    let refund = c.close();
    let fee10 = fee_on(prize, 10, 10);
    assert_eq!(refund, prize + reserve - fee10);
    assert_eq!(s.token.balance(&s.treasury), t_before + fee10);
    assert_eq!(s.token.balance(&s.creator), creator_before + refund);
    assert_eq!(s.token.balance(&s.factory_addr), 0);
}

#[test]
fn factory_close_forwards_and_rejects_unknown() {
    let s = setup();
    let (addr, _c) = new_chest(&s, 10 * XLM, 2, 7);
    let reserve = fee_on(20 * XLM, 10, 7);
    assert_eq!(s.factory.close(&addr), 20 * XLM + reserve);
    let stranger = Address::generate(&s.env);
    assert_eq!(
        s.factory.try_close(&stranger).unwrap_err().unwrap(),
        Error::UnknownChest
    );
}

#[test]
fn accrue_after_n_days_takes_fee_only_from_reserve() {
    let s = setup();
    let (addr, c) = new_chest(&s, 10 * XLM, 10, 30);
    let prize = 100 * XLM;
    let reserve = fee_on(prize, 10, 30);
    let t_before = s.token.balance(&s.treasury);
    advance(&s, 10 * DAY + 123); // 10 full days
    let fee = c.accrue_fees();
    assert_eq!(fee, fee_on(prize, 10, 10));
    assert_eq!(fee, XLM); // 100 XLM * 0.1% * 10 days
    assert_eq!(s.token.balance(&s.treasury), t_before + fee);
    let i = c.get_info();
    assert_eq!(i.prize_pool, prize); // prize untouched
    assert_eq!(i.fee_reserve, reserve - fee);
    assert_eq!(i.last_fee_ts, T0 + 10 * DAY);
    check_invariant(&s, &addr, &c);
    assert_eq!(c.accrue_fees(), 0);
    advance(&s, DAY - 200); // < 1 day more
    assert_eq!(c.accrue_fees(), 0);
}

#[test]
fn claim_charges_fee_before_paying_prize() {
    let s = setup();
    let (addr, c) = new_chest(&s, 10 * XLM, 10, 30);
    let p = Address::generate(&s.env);
    approve(&s, &addr, &p);
    let t_before = s.token.balance(&s.treasury);
    advance(&s, 5 * DAY);
    c.claim(&p, &nul(&s.env, 1), &proof(&s.env));
    let fee = fee_on(100 * XLM, 10, 5);
    assert_eq!(s.token.balance(&s.treasury), t_before + fee);
    assert_eq!(s.token.balance(&p), 10 * XLM);
    assert_eq!(c.get_info().prize_pool, 90 * XLM);
    check_invariant(&s, &addr, &c);
}

#[test]
fn last_winner_gets_exactly_amount_per_slot_after_many_days_of_fees() {
    let s = setup();
    let (addr, c) = new_chest(&s, 10 * XLM, 3, 30);
    let reserve = fee_on(30 * XLM, 10, 30);
    let treasury_start = s.token.balance(&s.treasury);
    let mut winners = soroban_sdk::vec![&s.env];
    for (i, day) in [0u64, 10, 29].iter().enumerate() {
        s.env.ledger().with_mut(|l| l.timestamp = T0 + day * DAY + 1);
        let p = Address::generate(&s.env);
        approve(&s, &addr, &p);
        c.claim(&p, &nul(&s.env, i as u8 + 1), &proof(&s.env));
        assert_eq!(s.token.balance(&p), 10 * XLM); // exactly, never reduced by fees
        winners.push_back(p);
        check_invariant(&s, &addr, &c);
    }
    assert_eq!(c.get_info().prize_pool, 0);
    // fees charged through day 29 only, never above the reserve
    let charged = s.token.balance(&s.treasury) - treasury_start;
    assert_eq!(charged, fee_on(30 * XLM, 10, 29));
    assert!(charged <= reserve);
}

#[test]
fn fee_never_exceeds_reserve() {
    let s = setup();
    let (addr, c) = new_chest(&s, 7 * XLM + 3, 3, 30);
    let prize = (7 * XLM + 3) * 3;
    let reserve = fee_on(prize, 10, 30);
    let t_before = s.token.balance(&s.treasury);
    advance(&s, 90 * DAY); // way past expiry
    let fee = c.accrue_fees();
    assert!(fee <= reserve);
    assert_eq!(s.token.balance(&s.treasury), t_before + fee);
    assert_eq!(c.get_info().fee_reserve, reserve - fee);
    assert_eq!(c.get_info().prize_pool, prize);
    assert_eq!(c.accrue_fees(), 0); // nothing more accrues after expiry
    check_invariant(&s, &addr, &c);
}

#[test]
fn expiry_blocks_claims_and_close_refunds_unclaimed_plus_leftover_reserve() {
    let s = setup();
    let (addr, c) = new_chest(&s, 10 * XLM, 10, 2);
    let p = Address::generate(&s.env);
    approve(&s, &addr, &p);
    c.claim(&p, &nul(&s.env, 1), &proof(&s.env)); // 1 of 10 claimed at day 0
    advance(&s, 5 * DAY); // way past the 2-day duration
    let err = c
        .try_claim(&p, &nul(&s.env, 2), &proof(&s.env))
        .unwrap_err()
        .unwrap();
    assert_eq!(err, ChestErr::ChestExpired);

    let creator_before = s.token.balance(&s.creator);
    let t_before = s.token.balance(&s.treasury);
    let reserve = fee_on(100 * XLM, 10, 2);
    let refund = c.close();
    let fee = fee_on(100 * XLM, 10, 2); // accrual stops at expiry (2 days)
    assert_eq!(refund, 90 * XLM + (reserve - fee));
    assert_eq!(s.token.balance(&s.creator), creator_before + refund);
    assert_eq!(s.token.balance(&s.treasury), t_before + fee);
    assert_eq!(s.token.balance(&s.factory_addr), 0);
}

#[test]
fn chest_init_rejected_if_not_called_by_factory() {
    let s = setup();
    let (addr, c) = new_chest(&s, 10 * XLM, 2, 7);
    let attacker = Address::generate(&s.env);
    let before = c.get_info();
    let args = soroban_sdk::vec![
        &s.env,
        attacker.clone().into_val(&s.env),
        attacker.clone().into_val(&s.env),
        attacker.clone().into_val(&s.env),
        attacker.clone().into_val(&s.env),
        String::from_str(&s.env, "pwned").into_val(&s.env),
        fp(&s.env).into_val(&s.env),
        1i128.into_val(&s.env),
        1u32.into_val(&s.env),
        1u32.into_val(&s.env),
        0u32.into_val(&s.env),
        0i128.into_val(&s.env),
    ];
    let r = s.env.try_invoke_contract::<(), soroban_sdk::Error>(
        &addr,
        &soroban_sdk::Symbol::new(&s.env, "__constructor"),
        args,
    );
    assert!(r.is_err(), "__constructor must not be callable directly");
    let after = c.get_info();
    assert_eq!(after.creator, before.creator);
    assert_eq!(after.question, before.question);
}

#[test]
fn duration_bounds_and_bad_amounts() {
    let s = setup();
    let q = String::from_str(&s.env, "q");
    for d in [0u32, 31] {
        let e = s
            .factory
            .try_create_chest(&s.creator, &q, &fp(&s.env), &XLM, &1, &d)
            .unwrap_err()
            .unwrap();
        assert_eq!(e, Error::BadDuration);
    }
    let e = s
        .factory
        .try_create_chest(&s.creator, &q, &fp(&s.env), &0, &1, &5)
        .unwrap_err()
        .unwrap();
    assert_eq!(e, Error::BadAmounts);
    let e = s
        .factory
        .try_create_chest(&s.creator, &q, &fp(&s.env), &XLM, &0, &5)
        .unwrap_err()
        .unwrap();
    assert_eq!(e, Error::BadAmounts);
    assert_eq!(s.factory.chest_count(), 0);
}

#[test]
fn set_fees_is_admin_only_and_chests_copy_fees() {
    let s = setup();
    let (_a1, c1) = new_chest(&s, 10 * XLM, 1, 5);
    s.factory.set_fees(&(2 * XLM), &100u32, &10u32);
    // auth was required from admin
    let auths = s.env.auths();
    assert_eq!(auths[0].0, s.admin);

    let cfg = s.factory.get_config();
    assert_eq!(cfg.creation_fee, 2 * XLM);
    assert_eq!(cfg.daily_fee_bps, 100);
    assert_eq!(cfg.max_duration_days, 10);

    // old chest unchanged, new chest copies the new fee
    assert_eq!(c1.get_info().daily_fee_bps, 10);
    let (_a2, c2) = new_chest(&s, 10 * XLM, 1, 5);
    assert_eq!(c2.get_info().daily_fee_bps, 100);
    // creation fee changed: 5 + 2
    assert_eq!(s.token.balance(&s.treasury), 7 * XLM);
    // 11 days now exceeds the new max
    let q = String::from_str(&s.env, "q");
    let e = s
        .factory
        .try_create_chest(&s.creator, &q, &fp(&s.env), &XLM, &1, &11)
        .unwrap_err()
        .unwrap();
    assert_eq!(e, Error::BadDuration);
    assert_eq!(s.token.balance(&s.factory_addr), 0);
}

#[test]
fn set_fees_without_admin_auth_fails() {
    let env = Env::default();
    // no mock_all_auths: admin auth is missing
    let admin = Address::generate(&env);
    let treasury = Address::generate(&env);
    let verifier = Address::generate(&env);
    let token = Address::generate(&env);
    let hash = env.deployer().upload_contract_wasm(chest_wasm::WASM);
    let f = env.register(ChestFactory, (admin, treasury, hash, verifier, token, 5 * XLM, 10u32, 30u32));
    let c = ChestFactoryClient::new(&env, &f);
    assert!(c.try_set_fees(&0, &10u32, &30u32).is_err());
}
