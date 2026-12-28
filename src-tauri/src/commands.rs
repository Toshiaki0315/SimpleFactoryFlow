//! 画面から呼ばれるコマンド。引数を渡すだけにし、ルールは持たない。

use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use factory_core::config::StageId;
use factory_core::line::{Candidate, LineId};
use factory_core::node::NodeId;
use factory_core::records::Records;
use factory_core::removal::Removal;
use factory_core::snapshot::{Snapshot, StageSummary};
use factory_core::state::{Game, GameError};
use factory_core::upgrade::Upgrade;
use factory_play::clock::Speed;
use factory_play::ledger::StorageError;
use tauri::ipc::{Channel, Invoke};
use tauri::{Runtime, State};

use crate::session::Session;
use crate::storage::Storage;

/// すべてのコマンドの受け口。
pub fn handler<R: Runtime>() -> impl Fn(Invoke<R>) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        list_stages,
        start_game,
        set_speed,
        connection_candidates,
        connect_nodes,
        remove_line,
        choose_upgrade,
        start_challenge,
        load_records,
        mark_tutorial_seen,
    ]
}

#[tauri::command]
fn list_stages(session: State<'_, Session>) -> Vec<StageSummary> {
    session.stages()
}

/// ゲームを始める。`seed` を省くと、毎回違う展開になる。
#[tauri::command]
fn start_game(
    session: State<'_, Session>,
    stage_id: StageId,
    seed: Option<u64>,
    on_snapshot: Channel<Snapshot>,
) -> Result<(), GameError> {
    let seed = seed.unwrap_or_else(seed_from_time);
    session.start(&stage_id, seed, move |snapshot| {
        on_snapshot.send(snapshot).is_ok()
    })
}

#[tauri::command]
fn set_speed(session: State<'_, Session>, speed: Speed) -> Result<(), GameError> {
    session.set_speed(speed)
}

#[tauri::command]
fn connection_candidates(
    session: State<'_, Session>,
    from_id: NodeId,
) -> Result<Vec<Candidate>, GameError> {
    session.with_game(|game| Ok(game.connection_candidates(&from_id)))
}

#[tauri::command]
fn connect_nodes(
    session: State<'_, Session>,
    from_id: NodeId,
    to_id: NodeId,
) -> Result<LineId, GameError> {
    session.with_game(|game| game.connect(&from_id, &to_id))
}

#[tauri::command]
fn remove_line(session: State<'_, Session>, line_id: LineId) -> Result<Removal, GameError> {
    session.with_game(|game| game.remove(line_id))
}

#[tauri::command]
fn choose_upgrade(session: State<'_, Session>, upgrade_id: Upgrade) -> Result<(), GameError> {
    session.with_game(|game| game.choose_upgrade(upgrade_id))
}

#[tauri::command]
fn start_challenge(session: State<'_, Session>) -> Result<(), GameError> {
    session.with_game(Game::start_challenge)
}

#[tauri::command]
fn load_records(storage: State<'_, Arc<Storage>>) -> Result<Records, StorageError> {
    storage.records()
}

#[tauri::command]
fn mark_tutorial_seen(storage: State<'_, Arc<Storage>>) -> Result<(), StorageError> {
    storage.mark_tutorial_seen()
}

fn seed_from_time() -> u64 {
    let elapsed = SystemTime::now().duration_since(UNIX_EPOCH);
    elapsed.map_or(0, |elapsed| elapsed.as_nanos() as u64)
}

#[cfg(test)]
mod tests;
