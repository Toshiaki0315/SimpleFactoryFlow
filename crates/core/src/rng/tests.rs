use super::Rng;

#[test]
fn 公開されている検証用の値と一致する() {
    let mut rng = Rng::new(1_234_567);
    let values: Vec<u64> = (0..5).map(|_| rng.next()).collect();
    assert_eq!(
        values,
        [
            6_457_827_717_110_365_317,
            3_203_168_211_198_807_973,
            9_817_491_932_198_370_423,
            4_593_380_528_125_082_431,
            16_408_922_859_458_223_821,
        ]
    );
}

#[test]
fn 指定した個数の範囲から偏りなく選ぶ() {
    for count in [1, 3, 4] {
        let mut rng = Rng::new(7);
        let mut chosen = vec![0; count];
        for _ in 0..count * 1000 {
            chosen[rng.below(count)] += 1;
        }
        assert!(
            chosen.iter().all(|n| (900..=1100).contains(n)),
            "{chosen:?}"
        );
    }
}

#[test]
fn 小数は0以上1未満の全体から偏りなく出る() {
    let mut rng = Rng::new(7);
    let mut tenths = [0; 10];
    for _ in 0..10_000 {
        let value = rng.unit();
        assert!((0.0..1.0).contains(&value));
        tenths[(value * 10.0) as usize] += 1;
    }
    assert!(
        tenths.iter().all(|n| (900..=1100).contains(n)),
        "{tenths:?}"
    );
}
