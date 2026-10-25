#![no_std]
//! ChestZK factory: deploys one `ChestOne` contract per chest.
//! The factory NEVER holds prize funds: creation fee goes creator -> treasury and
//! the prize goes creator -> chest, both inside `create_chest`.

use soroban_sdk::{
    contract, contractclient, contracterror, contractimpl, contracttype, token, Address, BytesN,
    Env, String, Symbol, Vec,
};

const TTL_THRESHOLD: u32 = 100_000;
const TTL_EXTEND: u32 = 700_000;
const MAX_QUESTION_LEN: u32 = 280;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    BadAmounts = 1,
    BadDuration = 2,
    BadFees = 3,
    QuestionTooLong = 4,
    UnknownChest = 5,
}

#[derive(Clone)]
#[contracttype]
pub struct Config {
    pub admin: Address,
    pub treasury: Address,
    pub chest_wasm_hash: BytesN<32>,
    pub verifier: Address,
    pub token: Address,
    /// stroops, charged once per chest, non-refundable
    pub creation_fee: i128,
    pub daily_fee_bps: u32,
    pub max_duration_days: u32,
}

#[derive(Clone)]
#[contracttype]
pub enum DataKey {
    Config,
    Count,
    ChestAt(u32),
    IsChest(Address),
}

#[contractclient(name = "ChestClient")]
pub trait ChestIface {
    fn close(env: Env) -> i128;
    fn creator(env: Env) -> Address;
}

#[contract]
pub struct ChestFactory;

#[contractimpl]
impl ChestFactory {
    #[allow(clippy::too_many_arguments)]
    pub fn __constructor(
        env: Env,
        admin: Address,
        treasury: Address,
        chest_wasm_hash: BytesN<32>,
        verifier: Address,
        token: Address,
        creation_fee: i128,
        daily_fee_bps: u32,
        max_duration_days: u32,
    ) {
        Self::check_fees(creation_fee, daily_fee_bps, max_duration_days).unwrap();
        let cfg = Config {
            admin,
            treasury,
            chest_wasm_hash,
            verifier,
            token,
            creation_fee,
            daily_fee_bps,
            max_duration_days,
        };
        env.storage().instance().set(&DataKey::Config, &cfg);
        env.storage().instance().set(&DataKey::Count, &0u32);
    }

    pub fn create_chest(
        env: Env,
        creator: Address,
        question: String,
        fingerprint: BytesN<32>,
        amount_per_slot: i128,
        slots: u32,
        duration_days: u32,
    ) -> Result<Address, Error> {
        creator.require_auth();
        let cfg = Self::cfg(&env);
        if amount_per_slot <= 0 || slots == 0 {
            return Err(Error::BadAmounts);
        }
        if duration_days == 0 || duration_days > cfg.max_duration_days {
            return Err(Error::BadDuration);
        }
        if question.len() > MAX_QUESTION_LEN {
            return Err(Error::QuestionTooLong);
        }
        let prize = amount_per_slot
            .checked_mul(slots as i128)
            .ok_or(Error::BadAmounts)?;
        // Prepaid fee reserve: simple, on the initial prize, for the whole duration.
        let reserve = prize
            .checked_mul(cfg.daily_fee_bps as i128)
            .and_then(|v| v.checked_mul(duration_days as i128))
            .ok_or(Error::BadAmounts)?
            / 10_000;

        let count: u32 = env.storage().instance().get(&DataKey::Count).unwrap();
        let mut salt = [0u8; 32];
        salt[28..].copy_from_slice(&count.to_be_bytes());

        let chest = env
            .deployer()
            .with_current_contract(BytesN::from_array(&env, &salt))
            .deploy_v2(
                cfg.chest_wasm_hash.clone(),
                (
                    creator.clone(),
                    cfg.verifier.clone(),
                    cfg.token.clone(),
                    cfg.treasury.clone(),
                    question,
                    fingerprint,
                    amount_per_slot,
                    slots,
                    duration_days,
                    cfg.daily_fee_bps,
                    reserve,
                ),
            );

        // Funds never pass through the factory.
        let tok = token::Client::new(&env, &cfg.token);
        if cfg.creation_fee > 0 {
            tok.transfer(&creator, &cfg.treasury, &cfg.creation_fee);
            env.events().publish(
                (Symbol::new(&env, "fee_creation"), chest.clone()),
                cfg.creation_fee,
            );
        }
        tok.transfer(&creator, &chest, &(prize + reserve));

        env.storage()
            .persistent()
            .set(&DataKey::ChestAt(count), &chest);
        env.storage()
            .persistent()
            .set(&DataKey::IsChest(chest.clone()), &true);
        env.storage().instance().set(&DataKey::Count, &(count + 1));
        env.events().publish(
            (Symbol::new(&env, "chest_created"),),
            (chest.clone(), creator),
        );
        Ok(chest)
    }

    /// Convenience forward: creator-only close of a chest made by this factory.
    pub fn close(env: Env, chest: Address) -> Result<i128, Error> {
        if !env
            .storage()
            .persistent()
            .has(&DataKey::IsChest(chest.clone()))
        {
            return Err(Error::UnknownChest);
        }
        let client = ChestClient::new(&env, &chest);
        // Root-level auth so the creator signs one entry covering the whole tree.
        client.creator().require_auth();
        Ok(client.close())
    }

    pub fn chest_count(env: Env) -> u32 {
        env.storage().instance().get(&DataKey::Count).unwrap_or(0)
    }

    /// Paginated, oldest first.
    pub fn list_chests(env: Env, start: u32, limit: u32) -> Vec<Address> {
        let count = Self::chest_count(env.clone());
        let mut out = Vec::new(&env);
        let end = core::cmp::min(count, start.saturating_add(limit));
        let mut i = start;
        while i < end {
            if let Some(a) = env.storage().persistent().get(&DataKey::ChestAt(i)) {
                env.storage()
                    .persistent()
                    .extend_ttl(&DataKey::ChestAt(i), TTL_THRESHOLD, TTL_EXTEND);
                out.push_back(a);
            }
            i += 1;
        }
        out
    }

    pub fn get_config(env: Env) -> Config {
        Self::cfg(&env)
    }

    /// Admin only. Affects chests created afterwards (each chest copies the fees).
    pub fn set_fees(
        env: Env,
        creation_fee: i128,
        daily_fee_bps: u32,
        max_duration_days: u32,
    ) -> Result<(), Error> {
        let mut cfg = Self::cfg(&env);
        cfg.admin.require_auth();
        Self::check_fees(creation_fee, daily_fee_bps, max_duration_days)?;
        cfg.creation_fee = creation_fee;
        cfg.daily_fee_bps = daily_fee_bps;
        cfg.max_duration_days = max_duration_days;
        env.storage().instance().set(&DataKey::Config, &cfg);
        Ok(())
    }

    pub fn set_treasury(env: Env, treasury: Address) {
        let mut cfg = Self::cfg(&env);
        cfg.admin.require_auth();
        cfg.treasury = treasury;
        env.storage().instance().set(&DataKey::Config, &cfg);
    }

    /// Admin only: wasm used for NEW chests (existing chests are unaffected).
    pub fn set_chest_wasm(env: Env, chest_wasm_hash: BytesN<32>) {
        let mut cfg = Self::cfg(&env);
        cfg.admin.require_auth();
        cfg.chest_wasm_hash = chest_wasm_hash;
        env.storage().instance().set(&DataKey::Config, &cfg);
    }

    fn cfg(env: &Env) -> Config {
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
        env.storage().instance().get(&DataKey::Config).unwrap()
    }

    fn check_fees(creation_fee: i128, bps: u32, max_days: u32) -> Result<(), Error> {
        if creation_fee < 0 || bps > 10_000 || max_days == 0 {
            return Err(Error::BadFees);
        }
        Ok(())
    }
}

#[cfg(test)]
mod test;
