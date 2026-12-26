use std::time::Duration;

use super::{Clock, Speed};

/// `rounds` 回に分けて進めた刻みの合計。
fn total(speed: Speed, rounds: u32, elapsed: Duration) -> u32 {
    let mut clock = Clock::new(1.0);
    (0..rounds).map(|_| clock.ticks(elapsed, speed)).sum()
}

#[test]
fn 速度に応じて_1秒に0か30か60刻み進める() {
    let elapsed = Duration::from_millis(100);
    assert_eq!(total(Speed::Paused, 10, elapsed), 0);
    // 小数の誤差で、最後の1刻みは次の回に回ることがある
    assert!((29..=30).contains(&total(Speed::Normal, 10, elapsed)));
    assert!((59..=60).contains(&total(Speed::Double, 10, elapsed)));
}

#[test]
fn 一倍速の倍率を_どの速度にも掛ける() {
    let count = |speed| {
        let mut clock = Clock::new(1.5);
        let elapsed = Duration::from_millis(100);
        (0..10).map(|_| clock.ticks(elapsed, speed)).sum::<u32>()
    };
    assert_eq!(count(Speed::Paused), 0);
    assert!((44..=45).contains(&count(Speed::Normal)));
    assert!((89..=90).contains(&count(Speed::Double)));
}

#[test]
fn 刻みに満たない時間は_次に持ち越す() {
    let mut clock = Clock::new(1.0);
    let ticks: Vec<_> = (0..4)
        .map(|_| clock.ticks(Duration::from_millis(20), Speed::Normal))
        .collect();
    assert_eq!(ticks, [0, 1, 0, 1]);
    // 1分間続けても、ずれがたまらない
    assert!((1799..=1800).contains(&total(Speed::Normal, 6000, Duration::from_millis(10))));
}

#[test]
fn 遅れが0_25秒を超えた分は捨てる() {
    let hour = Duration::from_secs(3600);
    assert_eq!(total(Speed::Normal, 1, hour), 7);
    assert_eq!(total(Speed::Double, 1, hour), 15);
    assert_eq!(total(Speed::Normal, 1, Duration::from_millis(240)), 7);
    assert_eq!(total(Speed::Normal, 1, Duration::from_millis(190)), 5);
}

#[test]
fn 停止中に過ぎた時間は_再開しても進まない() {
    let mut clock = Clock::new(1.0);
    for _ in 0..100 {
        clock.ticks(Duration::from_millis(100), Speed::Paused);
    }
    assert_eq!(clock.ticks(Duration::from_millis(10), Speed::Normal), 0);
}

#[test]
fn 速度は0と1と2だけを受け付ける() {
    let parse = |text: &str| serde_json::from_str::<Speed>(text);
    assert_eq!(parse("0").unwrap(), Speed::Paused);
    assert_eq!(parse("1").unwrap(), Speed::Normal);
    assert_eq!(parse("2").unwrap(), Speed::Double);
    for invalid in ["3", "-1", "1.5", "\"1\"", "null"] {
        assert!(parse(invalid).is_err(), "{invalid}");
    }
}
