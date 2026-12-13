# SafeMimic experiment log

Each controller has one 10,000-update training run with seed 0. Reported outcomes are closed-loop MuJoCo simulations. At updates 4,000, 4,500, 5,000, 7,500 and 10,000, test seeds 0, 1 and 2 each supplied 256 obstacle starts and 256 empty controls. Obstacle tests include 236 bounded rooms. Clean means no fall and no breach of the 2 cm clearance margin over ten seconds. Horizontal error is averaged over time observed before a fall, then over starts. Episode-bootstrap intervals pair outcomes by seed, episode, motion clip and start frame. The test set was reused to design later variants. Identical nominal seeds need not produce identical GPU-trained weights. Bootstrap intervals quantify variation in these starts and exclude run-to-run policy variation. Policies share initial conditions. Their subsequent motion and any motion-dependent obstacle replacements can differ. These runs establish performance on the named starts and seed.

## Controller comparison at 10,000 updates

Each family is represented by the 10,000-update controller with the most clean finishes. A finish requires ten seconds without a fall or a breach of the 2 cm margin.

| Controller | Clean / 768 | Rooms / 236 | Falls / 768 | Mean room error |
| --- | --- | --- | --- | --- |
| Constrained risk | 698 | 224 | 1 | 1.48 m |
| Monotone Epigraph | 664 | 224 | 1 | 2.13 m |
| Nominal QP | 620 | 192 | 60 | 1.56 m |

Constrained risk leads on total clean finishes. Monotone Epigraph matches its bounded-room count and tracks less closely. Nominal QP leads the QP family. The same 768 starts informed later designs. Each policy has one training seed. Independent training seeds and fresh rooms would test whether these differences persist.

## Candidate checkpoints

We inspected updates 4,000, 4,500, 5,000, 7,500 and 10,000. These are the highest clean counts observed in each family across the five checkpoints. They were selected on this test set.

| Family | Checkpoint | Updates | Clean / 768 | Rooms / 236 | Falls | Room error |
| --- | --- | --- | --- | --- | --- | --- |
| Epigraph | Epigraph | 4,500 | 704 | 222 | 3 | 1.93 m |
| QP | Nominal QP | 10,000 | 620 | 192 | 60 | 1.56 m |

## Training parameters

| Training family | Worlds | Actor batch | Model batch | Model fits / update | Logged simulator steps |
| --- | --- | --- | --- | --- | --- |
| Epigraph | 4,096 | 2,048 | 2,048 | 5 | 102,662,000 |
| QP | 512 | 128 | 256 | 3 | 12,865,500 |

All jobs use a 32-step imagined horizon, discount 0.99, initial learning rate 0.0004 and a 20 ms control step. The 10,000 iterations count learner updates. Training episode lengths vary with resets.

## Implementation and results

### Full-return Epigraph

Full 500-step simulator return for the critic. The original model used 16 steps and a bootstrapped tail.

At 10,000 updates it finished 444/768 obstacle starts and 9/236 rooms cleanly. In the bounded rooms it fell 222 times, breached the margin 77 times, and averaged 2.85 seconds upright. Mean room tracking error was 1.014 m. The matched empty control finished 768/768 cleanly.

[Training code](https://github.com/Lawliet9666/safemimic/tree/a643d1380f23dd3169b201d804ebbb4b694cc93c) · [Run archive, exact arguments and checkpoint](https://github.com/Lawliet9666/safemimic/tree/kaleb-xmimic-epigraph-full-return/results/safe_ckpt/aces_epigraph_full_return_s0_2526790) · [W&B training](https://forge.coreweave.com/wandb/kbnaveed-university-of-michigan/xmimic/runs/l0uxadmh) · [W&B evaluation and videos](https://forge.coreweave.com/wandb/kbnaveed-university-of-michigan/xmimic/runs/l0uxadmheval) · [Checkpoint scores](full-checkpoints.csv) · [Paired intervals](full-paired.csv) · [Training history](full-training.csv) · [Episode records](full-episodes.csv)

### Anchor at 3,500

Full-return critic plus a KL-limited actor anchored immediately before learning room avoidance.

At 10,000 updates it finished 508/768 obstacle starts and 96/236 rooms cleanly. In the bounded rooms it fell 0 times, breached the margin 140 times, and averaged 10.00 seconds upright. Mean room tracking error was 1.267 m. The matched empty control finished 768/768 cleanly.

[Training code](https://github.com/Lawliet9666/safemimic/tree/ed890f0df7432aa86851fd2aedbaa6384618e5ff) · [Run archive, exact arguments and checkpoint](https://github.com/Lawliet9666/safemimic/tree/kaleb-xmimic-epigraph-trust-region/results/safe_ckpt/aces_epigraph_anchor_s0_2527400) · [W&B training](https://forge.coreweave.com/wandb/kbnaveed-university-of-michigan/xmimic/runs/mzf9ecj0) · [W&B evaluation and videos](https://forge.coreweave.com/wandb/kbnaveed-university-of-michigan/xmimic/runs/mzf9ecj0eval) · [Checkpoint scores](anchor-checkpoints.csv) · [Paired intervals](anchor-paired.csv) · [Training history](anchor-training.csv) · [Episode records](anchor-episodes.csv)

### Anchor at 5,000

Same KL constraint, with the avoidance-trained reference captured at the training midpoint.

At 10,000 updates it finished 650/768 obstacle starts and 198/236 rooms cleanly. In the bounded rooms it fell 15 times, breached the margin 33 times, and averaged 9.54 seconds upright. Mean room tracking error was 2.330 m. The matched empty control finished 768/768 cleanly.

[Training code](https://github.com/Lawliet9666/safemimic/tree/f43a3f195105ddea6f923885f7560b8debcea48c) · [Run archive, exact arguments and checkpoint](https://github.com/Lawliet9666/safemimic/tree/kaleb-xmimic-epigraph-trust-region/results/safe_ckpt/aces_epigraph_late_s0_2528730) · [W&B training](https://forge.coreweave.com/wandb/kbnaveed-university-of-michigan/xmimic/runs/v2hi7r2i) · [W&B evaluation and videos](https://forge.coreweave.com/wandb/kbnaveed-university-of-michigan/xmimic/runs/v2hi7r2ieval) · [Checkpoint scores](late-checkpoints.csv) · [Paired intervals](late-paired.csv) · [Training history](late-training.csv) · [Episode records](late-episodes.csv)

### Monotone Epigraph

An integrated eight-slope critic enforces a nonincreasing, one-Lipschitz budget score. This ablation retains the original 16-step target and 65-point budget selection.

At 10,000 updates it finished 664/768 obstacle starts and 224/236 rooms cleanly. In the bounded rooms it fell 0 times, breached the margin 12 times, and averaged 10.00 seconds upright. Mean room tracking error was 2.134 m. The matched empty control finished 768/768 cleanly.

[Training code](https://github.com/Lawliet9666/safemimic/tree/ac59431f1818c8d51eb6ad16220ee8aba2fb4f56) · [Run archive, exact arguments and checkpoint](https://github.com/Lawliet9666/safemimic/tree/kaleb-xmimic-epigraph/results/safe_ckpt/aces_epigraph_monotone_s0_2528941) · [W&B training](https://forge.coreweave.com/wandb/kbnaveed-university-of-michigan/xmimic/runs/x0zhjuf4) · [W&B evaluation and videos](https://forge.coreweave.com/wandb/kbnaveed-university-of-michigan/xmimic/runs/x0zhjuf4eval) · [Checkpoint scores](monotone-checkpoints.csv) · [Paired intervals](monotone-paired.csv) · [Training history](monotone-training.csv) · [Episode records](monotone-episodes.csv)

### Nominal QP

Control-affine dynamics and a differentiable zero-buffer barrier QP on each applied and imagined command.

At 10,000 updates it finished 620/768 obstacle starts and 192/236 rooms cleanly. In the bounded rooms it fell 20 times, breached the margin 42 times, and averaged 9.48 seconds upright. Mean room tracking error was 1.564 m. The matched empty control finished 752/768 cleanly.

[Training code](https://github.com/Lawliet9666/safemimic/tree/dd7e47e2cbf02ef062a30d833de9de1e58c1acf2) · [Run archive, exact arguments and checkpoint](https://github.com/Lawliet9666/safemimic/tree/kaleb-xmimic-differentiable-qp/results/safe_ckpt/aces_qp_nominal_s0_2526827) · [W&B training](https://forge.coreweave.com/wandb/kbnaveed-university-of-michigan/xmimic/runs/efrqtlsc) · [W&B evaluation and videos](https://forge.coreweave.com/wandb/kbnaveed-university-of-michigan/xmimic/runs/efrqtlsceval) · [Checkpoint scores](nominal-checkpoints.csv) · [Paired intervals](nominal-paired.csv) · [Training history](nominal-training.csv) · [Episode records](nominal-episodes.csv)

### Hard-buffer QP

Hard 95th-percentile one-sided acceleration-error buffer from reserved simulator worlds.

At 10,000 updates it finished 0/768 obstacle starts and 0/236 rooms cleanly. In the bounded rooms it fell 236 times, breached the margin 81 times, and averaged 0.37 seconds upright. Mean room tracking error was 0.075 m. The matched empty control finished 715/768 cleanly.

[Training code](https://github.com/Lawliet9666/safemimic/tree/dd7e47e2cbf02ef062a30d833de9de1e58c1acf2) · [Run archive, exact arguments and checkpoint](https://github.com/Lawliet9666/safemimic/tree/kaleb-xmimic-differentiable-qp/results/safe_ckpt/aces_qp_calibrated_s0_2526828) · [W&B training](https://forge.coreweave.com/wandb/kbnaveed-university-of-michigan/xmimic/runs/5aoer575) · [W&B evaluation and videos](https://forge.coreweave.com/wandb/kbnaveed-university-of-michigan/xmimic/runs/5aoer575eval) · [Checkpoint scores](calibrated-checkpoints.csv) · [Paired intervals](calibrated-paired.csv) · [Training history](calibrated-training.csv) · [Episode records](calibrated-episodes.csv)

### Elastic-buffer QP

A shared optimization variable adjusts the uncertainty buffer while the nominal barriers stay hard.

At 10,000 updates it finished 357/768 obstacle starts and 70/236 rooms cleanly. In the bounded rooms it fell 165 times, breached the margin 134 times, and averaged 5.63 seconds upright. Mean room tracking error was 1.929 m. The matched empty control finished 738/768 cleanly.

[Training code](https://github.com/Lawliet9666/safemimic/tree/c261a7d9c02f3d28d00dc08ae49385ad0de4d3b5) · [Run archive, exact arguments and checkpoint](https://github.com/Lawliet9666/safemimic/tree/kaleb-xmimic-differentiable-qp/results/safe_ckpt/aces_qp_elastic_s0_2528109) · [W&B training](https://forge.coreweave.com/wandb/kbnaveed-university-of-michigan/xmimic/runs/vw77db4r) · [W&B evaluation and videos](https://forge.coreweave.com/wandb/kbnaveed-university-of-michigan/xmimic/runs/vw77db4reval) · [Checkpoint scores](elastic-checkpoints.csv) · [Paired intervals](elastic-paired.csv) · [Training history](elastic-training.csv) · [Episode records](elastic-episodes.csv)

### Distilled QP

Zero buffer plus an auxiliary loss from accepted QP projections at real replay starts.

At 10,000 updates it finished 591/768 obstacle starts and 170/236 rooms cleanly. In the bounded rooms it fell 58 times, breached the margin 45 times, and averaged 8.01 seconds upright. Mean room tracking error was 1.409 m. The matched empty control finished 726/768 cleanly.

[Training code](https://github.com/Lawliet9666/safemimic/tree/7a9219163e477c0a41e3c0ad34c4216b3953cdb9) · [Run archive, exact arguments and checkpoint](https://github.com/Lawliet9666/safemimic/tree/kaleb-xmimic-differentiable-qp/results/safe_ckpt/aces_qp_distill_s0_2528664) · [W&B training](https://forge.coreweave.com/wandb/kbnaveed-university-of-michigan/xmimic/runs/b6049ztb) · [W&B evaluation and videos](https://forge.coreweave.com/wandb/kbnaveed-university-of-michigan/xmimic/runs/b6049ztbeval) · [Checkpoint scores](distill-checkpoints.csv) · [Paired intervals](distill-paired.csv) · [Training history](distill-training.csv) · [Episode records](distill-episodes.csv)

### Posture QP

Four model-based posture constraints on relative pelvis height and up-axis alignment, using the evaluator's exact fall thresholds.

At 10,000 updates it finished 590/768 obstacle starts and 188/236 rooms cleanly. In the bounded rooms it fell 28 times, breached the margin 42 times, and averaged 9.20 seconds upright. Mean room tracking error was 1.537 m. The matched empty control finished 732/768 cleanly.

[Training code](https://github.com/Lawliet9666/safemimic/tree/fbe912110db0bead53e5e6341325b1f3c6713f2e) · [Run archive, exact arguments and checkpoint](https://github.com/Lawliet9666/safemimic/tree/kaleb-xmimic-differentiable-qp/results/safe_ckpt/aces_qp_posture_s0_2528824) · [W&B training](https://forge.coreweave.com/wandb/kbnaveed-university-of-michigan/xmimic/runs/qh4uzwoy) · [W&B evaluation and videos](https://forge.coreweave.com/wandb/kbnaveed-university-of-michigan/xmimic/runs/qh4uzwoyeval) · [Checkpoint scores](posture-checkpoints.csv) · [Paired intervals](posture-paired.csv) · [Training history](posture-training.csv) · [Episode records](posture-episodes.csv)

### Geometry-start QP

The fixed-penalty actor and normalizers at update 5,000 initialize the nominal QP, which gets 10,000 further updates. All other QP arms start from update 1,500 of the same tracker.

At 10,000 updates it finished 594/768 obstacle starts and 187/236 rooms cleanly. In the bounded rooms it fell 20 times, breached the margin 44 times, and averaged 9.48 seconds upright. Mean room tracking error was 1.508 m. The matched empty control finished 747/768 cleanly.

[Training code](https://github.com/Lawliet9666/safemimic/tree/97eb114dda42991b565222d9ec316804aee2e466) · [Run archive, exact arguments and checkpoint](https://github.com/Lawliet9666/safemimic/tree/kaleb-xmimic-differentiable-qp/results/safe_ckpt/aces_qp_warm_s0_2528937) · [W&B training](https://forge.coreweave.com/wandb/kbnaveed-university-of-michigan/xmimic/runs/a7hn779n) · [W&B evaluation and videos](https://forge.coreweave.com/wandb/kbnaveed-university-of-michigan/xmimic/runs/a7hn779neval) · [Checkpoint scores](warm-checkpoints.csv) · [Paired intervals](warm-paired.csv) · [Training history](warm-training.csv) · [Episode records](warm-episodes.csv)

## Reproduction

Run the Slurm launcher in the linked training revision with the arguments archived for that job. The four Epigraph refinements use 4,096 simulator worlds and train from scratch. QP arms initialize from fixed-penalty update 1,500 except the geometry-start QP at 5,000. They use 512 worlds, actor batch 128 and a 32-step imagination horizon. One H100 served each job. The archives include Slurm records, W&B metadata, the final checkpoint and a SHA-256 manifest for the five downloaded test checkpoints and videos. Source checkout checks found no changes to tracked files. Slurm's untracked live job log can set the dirty flag in training metadata.

The two historical controls use archived clean counts and room tracking errors from matched replays. Replay trajectories differed: fixed penalty had 641 clean finishes in replay and 628 in the archive, and constrained risk had 694 and 698 respectively. Their room-error entries describe the replay trajectories.

All ten training dashboards and ten evaluation dashboards reached the finished state in W&B. The geometry-start training log needed a second sync after a network timeout. The final dashboard returned 200 distinct logging intervals through update 10,000.

Local checks covered the action projection and its derivatives, barrier kinematics, posture constraints, critic monotonicity and checkpoint round trips. The initial QP regression set passed 50 tests. The final QP, Epigraph and constrained-risk subset passed 13 checks on the integrated QP branch. All four tests passed on the integrated monotone Epigraph branch. ACES outputs were checked against remote SHA-256 digests and the W&B uploads against their stored file digests.

[All controller scores](cross-method.csv) · [Falls and clearance](room-outcomes.csv) · [H100 time](compute.csv)

## Interpretation

At update 10,000, monotone Epigraph gained 16 clean finishes versus original Epigraph (paired 95% interval for the clean-rate difference −0.91 to +5.08 percentage points), reduced falls from four to one, and reduced mean room error by 0.377 m (paired 95% interval −0.441 to −0.310 m). Among rooms the critic predicted feasible, observed joint satisfaction dropped from 65/185 to 32/198. The selected tracking budget still needs independent validation.

Nominal QP had the highest clean count of the six QP controllers at the 10,000-update endpoint. Distillation reduced the fraction of commands changed by the QP from 36.2% to 6.9%, with 29 fewer clean finishes. Starting from a geometry-trained actor reduced mean tracking error but lost 26 clean finishes. The constrained-risk reference retained the highest 10,000-update clean count across these methods.
