import jax
import jax.numpy as jnp
import numpy as np

from af3_otd.losses import (
    COORDINATE_WINDOWS,
    MULTISCALE_WINDOWS,
    backbone_geometry_mae,
    backbone_pair_pae_crps,
    covariance_backbone_energy_score,
    edge_residual_energy_score,
    joint_backbone_lddt_energy_score,
    joint_backbone_pae_energy_score,
    joint_pae_energy_score,
    joint_residual_energy_score,
    joint_soft_lddt_energy_score,
    mehler_kernel_backbone_score,
    hermite4_backbone_score,
    moment4_backbone_score,
    moment_kernel_backbone_score,
    rms_backbone_energy_score,
    multiscale_backbone_energy_score,
    multiscale_backbone_variogram_score,
    multiscale_log_distance_energy_score,
    pair_pae_crps,
    random_subset_backbone_energy_score,
    soft_lddt_crps,
    sparse_contact_backbone_energy_score,
    spatial_multiscale_backbone_energy_score,
    structural_mehler_backbone_score,
)


def _synthetic_backbone(length=40):
    ca = jnp.stack((jnp.arange(length) * 3.8, jnp.zeros(length), jnp.zeros(length)), axis=-1)
    backbone = jnp.stack((
        ca + jnp.asarray([-1.0, 1.0, 0.0]), ca,
        ca + jnp.asarray([1.0, 1.0, 0.0]), ca + jnp.asarray([2.0, 1.0, 0.0]),
    ), axis=1)[None]
    return backbone, jnp.ones((1, length, 4), dtype=bool)


def test_structural_mehler_is_zero_for_exact_coordinate_distribution():
    reference, atom_mask = _synthetic_backbone()
    target = jnp.zeros_like(reference)
    samples = jnp.broadcast_to(target[:, None], (1, 3) + target.shape[1:])
    local, pair, metrics = structural_mehler_backbone_score(
        samples, target, reference, atom_mask
    )
    np.testing.assert_allclose(local, 0.0, atol=1e-5)
    np.testing.assert_allclose(pair, 0.0, atol=1e-4)
    assert metrics["local_distance_mehler_valid_dimensions"] > 0
    assert metrics["pair_frame_mehler_valid_dimensions"] > 0


def test_structural_mehler_ignores_rigid_translation():
    reference, atom_mask = _synthetic_backbone()
    target = jnp.zeros_like(reference)
    samples = jnp.zeros((1, 3) + reference.shape[1:])
    translated_reference = reference + jnp.asarray([20.0, -7.0, 3.0])
    first = structural_mehler_backbone_score(samples, target, reference, atom_mask)[:2]
    second = structural_mehler_backbone_score(
        samples, target, translated_reference, atom_mask
    )[:2]
    np.testing.assert_allclose(first, second, atol=1e-4)


def test_structural_mehler_has_finite_coordinate_gradients():
    reference, atom_mask = _synthetic_backbone()
    target = jnp.zeros_like(reference)
    samples = jnp.zeros((1, 3) + reference.shape[1:])
    samples = samples.at[:, 0, 10, 1, 1].set(0.2)

    def score(values):
        local, pair, _ = structural_mehler_backbone_score(
            values, target, reference, atom_mask
        )
        return local + pair

    gradient = jax.grad(score)(samples)
    assert jnp.isfinite(gradient).all()
    assert jnp.linalg.norm(gradient) > 0


def test_structural_mehler_has_finite_gradients_with_zero_padding():
    reference, atom_mask = _synthetic_backbone()
    reference = reference.at[:, 30:].set(0.0)
    atom_mask = atom_mask.at[:, 30:].set(False)
    target = jnp.zeros_like(reference)
    samples = jnp.zeros((1, 3) + reference.shape[1:])

    def score(values):
        local, pair, _ = structural_mehler_backbone_score(
            values, target, reference, atom_mask
        )
        return local + pair

    gradient = jax.grad(score)(samples)
    assert jnp.isfinite(gradient).all()


def test_mehler_kernel_score_matches_explicit_unbiased_estimator():
    samples = jnp.asarray([
        [[[[1.0, 0.0, 0.0]]], [[[0.0, 2.0, 0.0]]], [[[1.0, 1.0, 0.0]]]]
    ])
    target = jnp.asarray([[[[0.5, -1.0, 0.0]]]])
    atom_mask = jnp.ones((1, 1, 1), dtype=bool)
    rho = 0.5

    score, metrics = mehler_kernel_backbone_score(
        samples, target, atom_mask, rho=rho, coordinate_scale=1.0
    )

    x = np.asarray(samples).reshape(3, -1) / np.sqrt(3.0)
    y = np.asarray(target).reshape(-1) / np.sqrt(3.0)

    def kernel(left, right):
        squared_distance = np.sum((left - right) ** 2)
        return np.exp(-rho * squared_distance / (2 * (1 - rho**2)))

    expected = np.mean([
        kernel(x[i], x[j]) for i in range(3) for j in range(3) if i != j
    ])
    expected -= 2 * np.mean([kernel(member, y) for member in x])
    expected += kernel(y, y)
    np.testing.assert_allclose(
        metrics["mehler_kernel_full_score"], expected, rtol=1e-6, atol=1e-6
    )
    np.testing.assert_allclose(
        score, expected,
        rtol=1e-6, atol=1e-6,
    )
    np.testing.assert_allclose(
        metrics["mehler_kernel_centered_score"]
        + metrics["mehler_kernel_target_constant"],
        expected, rtol=1e-6, atol=1e-6,
    )


def test_mehler_kernel_ignores_masked_coordinates():
    samples = jnp.zeros((1, 2, 2, 1, 3)).at[:, :, 1].set(1000.0)
    target = jnp.zeros((1, 2, 1, 3)).at[:, 1].set(-1000.0)
    atom_mask = jnp.asarray([[[True], [False]]])
    _, metrics = mehler_kernel_backbone_score(samples, target, atom_mask)
    np.testing.assert_allclose(metrics["mehler_kernel_full_score"], 0.0, atol=1e-7)


def test_multiscale_mehler_is_mean_of_characteristic_scale_scores():
    samples = jnp.asarray([[
        [[[[0.0, 0.0, 0.0]]]],
        [[[[0.5, 0.0, 0.0]]]],
        [[[[1.0, 0.0, 0.0]]]],
    ]]).reshape(1, 3, 1, 1, 3)
    target = jnp.asarray([[[[0.25, 0.0, 0.0]]]])
    atom_mask = jnp.ones((1, 1, 1), dtype=bool)
    scales = (0.25, 1.0, 4.0)

    mixture, metrics = mehler_kernel_backbone_score(
        samples, target, atom_mask, coordinate_scales=scales
    )
    individual = [
        mehler_kernel_backbone_score(
            samples, target, atom_mask, coordinate_scale=scale
        )[0]
        for scale in scales
    ]

    np.testing.assert_allclose(mixture, jnp.mean(jnp.stack(individual)), rtol=1e-6)
    for scale, score in zip(scales, individual):
        label = f"{scale:g}".replace(".", "p")
        np.testing.assert_allclose(metrics[f"mehler_scale_{label}"], score)


def test_moment_kernel_score_matches_explicit_unbiased_estimator():
    samples = jnp.asarray([
        [[[[1.0, 0.0, 0.0]]], [[[0.0, 2.0, 0.0]]], [[[1.0, 1.0, 0.0]]]]
    ])
    target = jnp.asarray([[[[0.5, -1.0, 0.0]]]])
    atom_mask = jnp.ones((1, 1, 1), dtype=bool)

    score, metrics = moment_kernel_backbone_score(
        samples, target, atom_mask, coordinate_scale=1.0
    )

    x = np.asarray(samples).reshape(3, -1)
    y = np.asarray(target).reshape(-1)
    kernel = lambda left, right: left @ right + 0.5 * (left @ right) ** 2
    model_model = np.mean([
        kernel(x[i], x[j]) for i in range(3) for j in range(3) if i != j
    ])
    expected = model_model - 2 * np.mean([kernel(member, y) for member in x]) + kernel(y, y)
    np.testing.assert_allclose(
        metrics["moment_kernel_full_score"], expected, rtol=1e-6, atol=1e-6
    )
    np.testing.assert_allclose(
        score + metrics["moment_kernel_target_constant"], expected,
        rtol=1e-6, atol=1e-6,
    )
    np.testing.assert_allclose(
        score,
        metrics["weighted_moment_kernel_first_order"]
        + metrics["weighted_moment_kernel_second_order"],
        rtol=1e-6,
    )


def test_moment_kernel_ignores_masked_coordinates():
    samples = jnp.zeros((1, 2, 2, 1, 3)).at[:, :, 1].set(1000.0)
    target = jnp.zeros((1, 2, 1, 3)).at[:, 1].set(-1000.0)
    atom_mask = jnp.asarray([[[True], [False]]])
    score, _ = moment_kernel_backbone_score(samples, target, atom_mask)
    np.testing.assert_allclose(score, 0.0, atol=1e-7)


def test_hermite4_matches_explicit_unbiased_estimators():
    samples = jnp.asarray([[
        [[[[1.0, -0.5, 0.2]]]],
        [[[[0.3, 1.2, -0.7]]]],
        [[[[-0.8, 0.4, 1.1]]]],
    ]]).reshape(1, 3, 1, 1, 3)
    target = jnp.asarray([[[[0.6, -0.2, 0.9]]]])
    mask = jnp.ones((1, 1, 1), dtype=bool)
    score, metrics, normalized = hermite4_backbone_score(
        samples, target, mask, coordinate_scale=1.0
    )
    x = np.asarray(samples).reshape(3, 3)
    y = np.asarray(target).reshape(3)
    features = (
        lambda value: value,
        lambda value: None,
        lambda value: value**3 - 3 * value,
        lambda value: value**4 - 6 * value**2 + 3,
    )
    kernels = (
        lambda a, b: a @ b,
        lambda a, b: 0.5 * (a @ b) ** 2,
        lambda a, b: (features[2](a) @ features[2](b)) / 6,
        lambda a, b: (features[3](a) @ features[3](b)) / 24,
    )
    expected = []
    for kernel in kernels:
        model = np.mean([
            kernel(x[i], x[j]) for i in range(3) for j in range(3) if i != j
        ])
        cross = np.mean([kernel(member, y) for member in x])
        expected.append((model - 2 * cross + kernel(y, y)) / 3)
    np.testing.assert_allclose(normalized, expected, rtol=2e-6, atol=2e-6)
    np.testing.assert_allclose(score, np.sum(expected), rtol=2e-6, atol=2e-6)
    for order, value in enumerate(expected, 1):
        np.testing.assert_allclose(
            metrics[f"hermite_h{order}_normalized"], value,
            rtol=2e-6, atol=2e-6,
        )


def test_moment4_matches_full_tensor_mse_normalized_by_dimension_power():
    samples = jnp.asarray([[
        [[[[1.0, -0.5, 0.2]]]],
        [[[[0.3, 1.2, -0.7]]]],
        [[[[-0.8, 0.4, 1.1]]]],
    ]]).reshape(1, 3, 1, 1, 3)
    target = jnp.asarray([[[[0.6, -0.2, 0.9]]]])
    mask = jnp.ones((1, 1, 1), dtype=bool)
    score, metrics, orders = moment4_backbone_score(
        samples, target, mask, coordinate_scale=1.0
    )
    x = np.asarray(samples).reshape(3, 3)
    y = np.asarray(target).reshape(3)
    expected = []
    for order in range(1, 5):
        kernel = lambda a, b: ((a @ b) / 3) ** order
        model = np.mean([
            kernel(x[i], x[j]) for i in range(3) for j in range(3) if i != j
        ])
        cross = np.mean([kernel(member, y) for member in x])
        expected.append(model - 2 * cross + kernel(y, y))
    np.testing.assert_allclose(orders, expected, rtol=2e-6, atol=2e-6)
    np.testing.assert_allclose(score, np.sum(expected), rtol=2e-6, atol=2e-6)
    for order, value in enumerate(expected, 1):
        np.testing.assert_allclose(
            metrics[f"moment_m{order}"], value, rtol=2e-6, atol=2e-6
        )


def test_moment4_ignores_masked_coordinates():
    samples = jnp.zeros((1, 2, 2, 1, 3)).at[:, :, 1].set(1000.0)
    target = jnp.zeros((1, 2, 1, 3)).at[:, 1].set(-1000.0)
    mask = jnp.asarray([[[True], [False]]])
    score, _, orders = moment4_backbone_score(samples, target, mask)
    np.testing.assert_allclose(score, 0.0, atol=1e-7)
    np.testing.assert_allclose(orders, 0.0, atol=1e-7)


def test_hermite4_gaussian_u_statistics_are_zero_in_expectation():
    # Independent model and target draws from the same N(0,I) law. Averaging
    # many synthetic conditions verifies the U-statistic, including H3/H4.
    batch, count, dimensions = 2048, 16, 3
    model_key, target_key = jax.random.split(jax.random.PRNGKey(501))
    samples = jax.random.normal(
        model_key, (batch, count, 1, 1, dimensions)
    )
    target = jax.random.normal(target_key, (batch, 1, 1, dimensions))
    mask = jnp.ones((batch, 1, 1), dtype=bool)
    _, _, normalized = hermite4_backbone_score(
        samples, target, mask, coordinate_scale=1.0
    )
    # With one observed target the empirical target law is delta_y, hence the
    # self-kernel constant remains. For standard normal Hermite features the
    # expectations are one per diagonal order; full K2 additionally contains
    # every covariance component and has expectation (D+1)/2 after /D.
    expected = np.asarray([1.0, (dimensions + 1) / 2, 1.0, 1.0])
    # H4 has high finite-sample variance even with thousands of conditions.
    np.testing.assert_allclose(np.asarray(normalized), expected, atol=0.16)


def test_hermite_second_order_detects_offdiagonal_covariance():
    # Both ensembles have identical marginal second moments, but opposite
    # covariance. K2=1/2<x,y>^2 retains the full covariance matrix.
    samples = jnp.asarray([[
        [[[[1., 1., 0.]]]], [[[[-1., -1., 0.]]]],
        [[[[1., 1., 0.]]]], [[[[-1., -1., 0.]]]],
    ]]).reshape(1, 4, 1, 1, 3)
    target = jnp.asarray([[[[1., -1., 0.]]]])
    mask = jnp.ones((1, 1, 1), dtype=bool)
    _, metrics, _ = hermite4_backbone_score(samples, target, mask)
    assert abs(float(metrics["hermite_h2_normalized"])) > 1e-3


def test_rms_energy_score_uses_cartesian_dimension_normalization():
    samples = jnp.asarray([[
        [[[[1., 0., 0.]]]],
        [[[[0., 1., 0.]]]],
    ]]).reshape(1, 2, 1, 1, 3)
    target = jnp.zeros((1, 1, 1, 3))
    mask = jnp.ones((1, 1, 1), dtype=bool)
    score, metrics = rms_backbone_energy_score(samples, target, mask)
    expected_accuracy = 1 / np.sqrt(3)
    expected_diversity = np.sqrt(2 / 3)
    np.testing.assert_allclose(metrics["rms_energy_accuracy"], expected_accuracy)
    np.testing.assert_allclose(metrics["rms_energy_diversity"], expected_diversity)
    np.testing.assert_allclose(
        score, expected_accuracy - 0.5 * expected_diversity, rtol=2e-7
    )


def test_covariance_score_exactly_sums_normalized_offdiagonal_moments():
    length = 4
    samples = jnp.zeros((1, 3, length, 4, 3))
    samples = samples.at[:, 1, :, 1, 0].set(1.0)
    samples = samples.at[:, 2, :, 1, 0].set(-1.0)
    target = jnp.zeros((1, length, 4, 3)).at[:, :, 1, 0].set(0.4)
    atom_mask = jnp.ones((1, length, 4), dtype=bool)

    score, metrics = covariance_backbone_energy_score(
        samples, target, atom_mask, jax.random.PRNGKey(0),
        exact_pairs=True, pair_chunk_size=2,
    )

    np.testing.assert_allclose(
        metrics["coordinate_pair_second_moment_centered_sum"],
        6 * metrics["coordinate_pair_second_moment_centered_mean"],
        rtol=1e-6,
    )
    np.testing.assert_allclose(
        score,
        metrics["coordinate_residue_sum_es"]
        + metrics["coordinate_pair_second_moment_centered_sum"]
        + metrics["coordinate_es_global"],
        rtol=1e-6,
    )

    _, unscaled_metrics = covariance_backbone_energy_score(
        samples, target, atom_mask, jax.random.PRNGKey(0),
        exact_pairs=True, pair_chunk_size=2, coordinate_scale=1.0,
    )
    np.testing.assert_allclose(
        metrics["coordinate_residue_sum_es"],
        unscaled_metrics["coordinate_residue_sum_es"] / 10.0,
        rtol=5e-5, atol=2e-7,
    )
    np.testing.assert_allclose(
        metrics["coordinate_pair_second_moment_centered_sum"],
        unscaled_metrics["coordinate_pair_second_moment_centered_sum"] / 10**4,
        rtol=2e-5,
    )


def test_spatial_multiscale_coordinate_score_is_rigid_gauge_invariant():
    ca = jnp.asarray([[0., 0., 0.], [3.8, .2, 0.], [7.4, 1., .3]])
    offsets = jnp.asarray([[-1.2, .7, 0.], [0., 0., 0.], [1.3, .4, 0.], [2.1, 1., 0.]])
    reference = ca[None, :, None, :] + offsets[None, None]
    samples = jnp.zeros((1, 3, 3, 4, 3)).at[:, 1:, 1, :, 1].set(.2)
    target = jnp.zeros((1, 3, 4, 3)).at[:, 2, :, 2].set(.3)
    atom_mask = jnp.ones((1, 3, 4), dtype=bool)
    score, metrics = spatial_multiscale_backbone_energy_score(
        samples, target, atom_mask, reference, radii=(4., 8.)
    )
    angle = .7
    rotation = jnp.asarray([
        [jnp.cos(angle), -jnp.sin(angle), 0.],
        [jnp.sin(angle), jnp.cos(angle), 0.],
        [0., 0., 1.],
    ])
    moved_score, _ = spatial_multiscale_backbone_energy_score(
        samples @ rotation.T, target @ rotation.T, atom_mask,
        reference @ rotation.T + jnp.asarray([2., -1., 3.]), radii=(4., 8.)
    )
    np.testing.assert_allclose(score, moved_score, rtol=2e-5, atol=2e-5)
    expected = np.mean([
        metrics["spatial_coordinate_es_atomic"],
        metrics["spatial_coordinate_es_r4"],
        metrics["spatial_coordinate_es_r8"],
    ])
    np.testing.assert_allclose(score, expected, atol=1e-6)


def test_multiscale_backbone_score_combines_one_field_across_scales():
    samples = jnp.zeros((1, 3, 4, 4, 3))
    samples = samples.at[:, 1, 1, 0, 1].set(.4)
    samples = samples.at[:, 2, 2, 3, 2].set(-.3)
    target = jnp.zeros((1, 4, 4, 3)).at[:, 1, 2, 1].set(.2)
    atom_mask = jnp.ones((1, 4, 4), dtype=bool).at[:, 3].set(False)
    score, metrics = multiscale_backbone_energy_score(
        samples, target, atom_mask, window_sizes=(1, 2, 4)
    )
    intermediate = np.mean([
        metrics["coordinate_es_w2"], metrics["coordinate_es_w4"]
    ])
    expected = (
        .8 * metrics["coordinate_es_w1"]
        + .1 * intermediate
        + .1 * metrics["coordinate_es_global"]
    )
    np.testing.assert_allclose(score, expected, atol=1e-6)
    np.testing.assert_allclose(metrics["multiscale_coordinate_es"], expected, atol=1e-6)
    for scale in (1, 2, 4):
        prefix = f"coordinate_es_w{scale}"
        np.testing.assert_allclose(
            metrics[prefix],
            metrics[f"{prefix}_accuracy"] - .5 * metrics[f"{prefix}_diversity"],
            atol=1e-6,
        )


def test_random_subset_score_exposes_bivariate_dependence():
    atom_mask = jnp.zeros((1, 2, 4), dtype=bool).at[:, :, 1].set(True)
    target = jnp.zeros((1, 2, 4, 3)).at[:, :, 1, 0].set(1.0)
    values = jnp.asarray([-1.0, -1.0, 1.0, 1.0])
    coupled = jnp.zeros((1, 4, 2, 4, 3))
    coupled = coupled.at[0, :, 0, 1, 0].set(values)
    coupled = coupled.at[0, :, 1, 1, 0].set(values)
    anticorrelated = coupled.at[0, :, 1, 1, 0].set(values[::-1])
    settings = dict(
        atom_mask=atom_mask,
        key=jax.random.PRNGKey(11),
        subset_sizes=(1, 2),
        subset_counts=(32, 32),
        marginal_weight=0.5,
        intermediate_weight=0.5,
        global_weight=0.0,
    )
    coupled_score, coupled_metrics = random_subset_backbone_energy_score(
        coupled, target, **settings
    )
    anticorrelated_score, anticorrelated_metrics = random_subset_backbone_energy_score(
        anticorrelated, target, **settings
    )
    np.testing.assert_allclose(
        coupled_metrics["coordinate_subset_es_s1"],
        anticorrelated_metrics["coordinate_subset_es_s1"],
        atol=1e-6,
    )
    assert coupled_metrics["coordinate_subset_es_s2"] < anticorrelated_metrics[
        "coordinate_subset_es_s2"
    ]
    assert coupled_score < anticorrelated_score


def test_sparse_contact_score_exposes_af3_neighbour_dependence():
    length = 3
    reference = jnp.zeros((1, length, 4, 3))
    reference = reference.at[0, :, 1, 0].set(jnp.asarray([0.0, 1.0, 10.0]))
    atom_mask = jnp.zeros((1, length, 4), dtype=bool).at[:, :, 1].set(True)
    target = jnp.zeros((1, length, 4, 3)).at[:, :2, 1, 0].set(1.0)
    values = jnp.asarray([-1.0, -1.0, 1.0, 1.0])
    coupled = jnp.zeros((1, 4, length, 4, 3))
    coupled = coupled.at[0, :, 0, 1, 0].set(values)
    coupled = coupled.at[0, :, 1, 1, 0].set(values)
    anticorrelated = coupled.at[0, :, 1, 1, 0].set(values[::-1])
    coupled_score, _ = sparse_contact_backbone_energy_score(
        coupled, target, atom_mask, reference, neighbours=(1,)
    )
    anticorrelated_score, _ = sparse_contact_backbone_energy_score(
        anticorrelated, target, atom_mask, reference, neighbours=(1,)
    )
    assert coupled_score < anticorrelated_score


def test_sparse_contact_score_uses_disjoint_neighbour_rank_shells():
    length = 5
    reference = jnp.zeros((1, length, 4, 3))
    reference = reference.at[0, :, 1, 0].set(jnp.arange(length, dtype=float))
    atom_mask = jnp.ones((1, length, 4), dtype=bool)
    target = jnp.zeros((1, length, 4, 3))
    samples = jnp.zeros((1, 2, length, 4, 3))

    _, metrics = sparse_contact_backbone_energy_score(
        samples, target, atom_mask, reference, neighbours=(1, 3)
    )

    assert "backbone_contact_es_k1" in metrics
    assert "backbone_contact_es_k2_3" in metrics
    assert "backbone_contact_es_k3" not in metrics


def test_random_subset_score_is_rigid_gauge_invariant():
    ca = jnp.asarray([[0., 0., 0.], [3.8, .2, 0.], [7.5, .5, .2]])
    offsets = jnp.asarray([
        [-1.2, .7, 0.], [0., 0., 0.], [1.3, .4, 0.], [2.1, 1., 0.]
    ])
    reference = ca[None, :, None, :] + offsets[None, None]
    samples = jnp.zeros((1, 3, 3, 4, 3)).at[:, 1:, 1, :, 1].set(.2)
    target = jnp.zeros((1, 3, 4, 3)).at[:, 2, :, 2].set(.3)
    atom_mask = jnp.ones((1, 3, 4), dtype=bool)
    settings = dict(
        atom_mask=atom_mask, key=jax.random.PRNGKey(5),
        subset_sizes=(1, 2), subset_counts=(8, 8), reference=reference,
    )
    score, _ = random_subset_backbone_energy_score(samples, target, **settings)
    angle = .7
    rotation = jnp.asarray([
        [jnp.cos(angle), -jnp.sin(angle), 0.],
        [jnp.sin(angle), jnp.cos(angle), 0.],
        [0., 0., 1.],
    ])
    translation = jnp.asarray([4., -2., 1.])
    moved = (reference[:, None] + samples) @ rotation.T + translation
    moved_residuals = moved - reference[:, None]
    moved_score, _ = random_subset_backbone_energy_score(
        moved_residuals, target, **settings
    )
    np.testing.assert_allclose(moved_score, score, rtol=2e-5, atol=2e-5)


def test_coordinate_windows_cover_marginal_local_and_protein_scales():
    assert COORDINATE_WINDOWS == (1, 2, 4, 8, 16, 32, 64, 128, 256)
    assert all(right == 2 * left for left, right in zip(
        COORDINATE_WINDOWS, COORDINATE_WINDOWS[1:]
    ))


def test_gauge_fixed_scores_ignore_global_sample_rigid_motion():
    ca = jnp.asarray([[0., 0., 0.], [3.8, .2, 0.], [7.5, .5, .2], [11.2, .3, .4]])
    offsets = jnp.asarray([
        [-1.2, .7, 0.], [0., 0., 0.], [1.3, .4, 0.], [2.1, 1., 0.]
    ])
    reference = ca[None, :, None, :] + offsets[None, None]
    samples = jnp.zeros((1, 3, 4, 4, 3))
    samples = samples.at[:, 1, 2:, :, 1].set(.3)
    samples = samples.at[:, 2, 1:3, :, 2].set(-.2)
    target = jnp.zeros((1, 4, 4, 3)).at[:, 2:, :, 1].set(.15)
    atom_mask = jnp.ones((1, 4, 4), dtype=bool)

    angle = .7
    rotation = jnp.asarray([
        [jnp.cos(angle), -jnp.sin(angle), 0.],
        [jnp.sin(angle), jnp.cos(angle), 0.],
        [0., 0., 1.],
    ])
    translation = jnp.asarray([4., -2., 1.])
    moved_coordinates = (reference[:, None] + samples) @ rotation.T + translation
    moved_residuals = moved_coordinates - reference[:, None]

    original, _ = multiscale_backbone_energy_score(
        samples, target, atom_mask, window_sizes=(1, 2), reference=reference
    )
    moved, _ = multiscale_backbone_energy_score(
        moved_residuals, target, atom_mask, window_sizes=(1, 2), reference=reference
    )
    np.testing.assert_allclose(moved, original, rtol=2e-5, atol=2e-5)

    original_variogram, metrics = multiscale_backbone_variogram_score(
        samples, target, atom_mask, reference=reference, lags=(1, 2)
    )
    moved_variogram, _ = multiscale_backbone_variogram_score(
        moved_residuals, target, atom_mask, reference=reference, lags=(1, 2)
    )
    np.testing.assert_allclose(
        moved_variogram, original_variogram, rtol=2e-5, atol=2e-5
    )
    np.testing.assert_allclose(
        original_variogram,
        np.mean([
            metrics["coordinate_variogram_lag1"],
            metrics["coordinate_variogram_lag2"],
        ]),
        atol=1e-6,
    )


def test_multiscale_log_distance_score_is_finite_and_reports_each_scale():
    reference = jnp.asarray([[[0., 0., 0.], [3.8, 0., 0.], [7.6, .2, 0.], [11.4, .4, 0.]]])
    samples = jnp.zeros((1, 3, 4, 3))
    samples = samples.at[:, 1, 2, 1].set(.4).at[:, 2, 3, 2].set(-.3)
    target = jnp.zeros((1, 4, 3)).at[:, 2, 1].set(.2)
    mask = jnp.asarray([[True, True, True, False]])
    score, metrics = multiscale_log_distance_energy_score(
        samples, target, reference, mask, window_sizes=(2, 4)
    )
    assert np.isfinite(score)
    np.testing.assert_allclose(
        score,
        np.mean([metrics["log_distance_es_w2"], metrics["log_distance_es_w4"]]),
        atol=1e-6,
    )
    for size in (2, 4):
        prefix = f"log_distance_es_w{size}"
        np.testing.assert_allclose(
            metrics[prefix],
            metrics[f"{prefix}_accuracy"] - 0.5 * metrics[f"{prefix}_diversity"],
            atol=1e-6,
        )


def test_joint_backbone_lddt_scores_all_valid_ncco_atoms():
    ca = jnp.asarray([[0., 0., 0.], [3.8, .2, 0.], [7.5, .5, .2]])
    offsets = jnp.asarray([
        [-1.2, .7, 0.], [0., 0., 0.], [1.3, .4, 0.], [2.1, 1., 0.]
    ])
    reference = ca[None, :, None, :] + offsets[None, None]
    samples = jnp.zeros((1, 3, 3, 4, 3))
    samples = samples.at[:, 1, 1, 0, 1].set(.4)
    samples = samples.at[:, 2, 2, 3, 2].set(-.3)
    target = jnp.zeros((1, 3, 4, 3)).at[:, 1, 2, 1].set(.2)
    atom_mask = jnp.ones((1, 3, 4), dtype=bool)
    score, metrics = joint_backbone_lddt_energy_score(
        samples, target, reference, atom_mask
    )
    assert np.isfinite(score)
    np.testing.assert_allclose(
        score,
        metrics["joint_soft_lddt_es_accuracy"]
        - .5 * metrics["joint_soft_lddt_es_diversity"],
        atol=1e-6,
    )


def test_edge_residual_score_uses_sequence_and_reference_contact_families():
    reference = jnp.asarray([[
        [0., 0., 0.], [3.8, 0., 0.], [7.6, .2, 0.], [11.4, .4, 0.],
        [11.5, 4., 0.], [7.7, 4.1, 0.], [3.9, 4., 0.], [.1, 3.9, 0.],
    ]])
    samples = jnp.zeros((1, 3, 8, 3))
    samples = samples.at[:, 1, 2, 1].set(.4).at[:, 2, 6, 2].set(-.3)
    target = jnp.zeros((1, 8, 3)).at[:, 2, 1].set(.2)
    mask = jnp.ones((1, 8), dtype=bool)
    score, metrics = edge_residual_energy_score(
        samples, target, reference, mask,
        sequence_lags=(1, 3), contact_cutoff=5.0, contact_neighbours=2,
    )
    assert np.isfinite(score)
    np.testing.assert_allclose(
        score,
        metrics["edge_residual_es_accuracy"]
        - .5 * metrics["edge_residual_es_diversity"],
        atol=1e-6,
    )
    for family in ("seq1", "seq3", "contact"):
        prefix = f"edge_residual_es_{family}"
        assert np.isfinite(metrics[prefix])
        np.testing.assert_allclose(
            metrics[prefix],
            metrics[f"{prefix}_accuracy"] - .5 * metrics[f"{prefix}_diversity"],
            atol=1e-6,
        )


def test_joint_score_uses_masked_full_field_and_off_diagonal_pairs():
    reference = jnp.asarray([[[0., 0., 0.], [3.8, 0., 0.], [4., 3.7, 0.], [0., 0., 0.]]])
    samples = jnp.asarray([[[[1., 0., 0.], [0., 2., 0.], [0., 0., 3.], [99., 0., 0.]],
                            [[0., 1., 0.], [2., 0., 0.], [0., 1., 1.], [88., 0., 0.]],
                            [[-1., 0., 1.], [0., -2., 0.], [1., 0., 0.], [77., 0., 0.]]]])
    target = jnp.asarray([[[.5, 0., 0.], [0., 1., 0.], [0., 0., 1.], [55., 0., 0.]]])
    mask = jnp.asarray([[True, True, True, False]])
    score, terms = joint_residual_energy_score(samples, target, reference, mask)
    assert np.isfinite(score)
    np.testing.assert_allclose(
        score,
        terms["joint_residual_es_accuracy"] - .5 * terms["joint_residual_es_diversity"],
        atol=1e-6,
    )


def test_pae_crps_is_finite_for_geometry():
    reference = jnp.asarray([[[0., 0., 0.], [3.8, 0., 0.], [4., 3.7, 0.], [5., 4., 3.6]]])
    samples = jnp.zeros((1, 3, 4, 3)).at[:, 1:, -1, 0].set(.2)
    target = jnp.zeros((1, 4, 3)).at[:, -1, 1].set(.3)
    score, _ = pair_pae_crps(samples, target, reference, jnp.ones((1, 4), dtype=bool))
    assert np.isfinite(score)


def test_joint_ca_pae_score_uses_complete_directional_matrix():
    reference = jnp.asarray([[[0., 0., 0.], [3.8, 0., 0.], [4., 3.7, 0.], [5., 4., 3.6]]])
    samples = jnp.zeros((1, 3, 4, 3)).at[:, 1:, -1, 0].set(.2)
    target = jnp.zeros((1, 4, 3)).at[:, -1, 1].set(.3)
    score, terms = joint_pae_energy_score(
        samples, target, reference, jnp.ones((1, 4), dtype=bool)
    )
    assert np.isfinite(score)
    np.testing.assert_allclose(
        score,
        terms["joint_pae_es_accuracy"] - .5 * terms["joint_pae_es_diversity"],
        atol=1e-6,
    )
    assert np.isfinite(terms["pair_pae_crps"])
    np.testing.assert_allclose(
        terms["global_pae_crps"],
        terms["global_pae_crps_accuracy"]
        - .5 * terms["global_pae_crps_diversity"],
        atol=1e-6,
    )
    for window_size in MULTISCALE_WINDOWS:
        prefix = f"pae_es_w{window_size}"
        np.testing.assert_allclose(
            terms[prefix],
            terms[f"{prefix}_accuracy"] - .5 * terms[f"{prefix}_diversity"],
            atol=1e-6,
        )
    assert np.isfinite(terms["pae_macro_rho"])


def test_soft_lddt_crps_has_unbiased_accuracy_diversity_decomposition():
    reference = jnp.asarray([[[0., 0., 0.], [3.8, 0., 0.], [4., 3.7, 0.], [5., 4., 3.6]]])
    samples = jnp.zeros((1, 3, 4, 3)).at[:, 1:, -1, 0].set(.2)
    target = jnp.zeros((1, 4, 3)).at[:, -1, 1].set(.3)
    score, terms = soft_lddt_crps(
        samples, target, jnp.ones((1, 4), dtype=bool), reference,
    )
    assert np.isfinite(score)
    np.testing.assert_allclose(
        score,
        terms["soft_lddt_crps_accuracy"] - .5 * terms["soft_lddt_crps_diversity"],
        atol=1e-6,
    )


def test_joint_soft_lddt_score_uses_complete_masked_profile():
    reference = jnp.asarray([[[0., 0., 0.], [3.8, 0., 0.], [4., 3.7, 0.], [5., 4., 3.6]]])
    samples = jnp.zeros((1, 3, 4, 3)).at[:, 1:, -1, 0].set(.2)
    target = jnp.zeros((1, 4, 3)).at[:, -1, 1].set(.3)
    mask = jnp.asarray([[True, True, True, False]])
    score, terms = joint_soft_lddt_energy_score(samples, target, mask, reference)
    assert np.isfinite(score)
    np.testing.assert_allclose(
        score,
        terms["joint_soft_lddt_es_accuracy"]
        - .5 * terms["joint_soft_lddt_es_diversity"],
        atol=1e-6,
    )
    assert np.isfinite(terms["soft_lddt_crps"])
    np.testing.assert_allclose(
        terms["global_soft_lddt_crps"],
        terms["global_soft_lddt_crps_accuracy"]
        - .5 * terms["global_soft_lddt_crps_diversity"],
        atol=1e-6,
    )
    for window_size in MULTISCALE_WINDOWS:
        prefix = f"soft_lddt_es_w{window_size}"
        np.testing.assert_allclose(
            terms[prefix],
            terms[f"{prefix}_accuracy"] - .5 * terms[f"{prefix}_diversity"],
            atol=1e-6,
        )
    assert np.isfinite(terms["soft_lddt_macro_rho"])


def test_joint_backbone_lddt_reports_proper_global_and_marginal_crps():
    ca = jnp.asarray([[0., 0., 0.], [3.8, 0., 0.], [7.4, 1., 0.]])
    offsets = jnp.asarray([[-1.2, .7, 0.], [0., 0., 0.], [1.3, .4, 0.], [2.1, 1., 0.]])
    reference = ca[None, :, None, :] + offsets[None, None]
    samples = jnp.zeros((1, 3, 3, 4, 3)).at[:, 1:, 1, 1, 1].set(.2)
    target = jnp.zeros((1, 3, 4, 3)).at[:, 1, 1, 2].set(.3)
    atom_mask = jnp.ones((1, 3, 4), dtype=bool)
    _, terms = joint_backbone_lddt_energy_score(
        samples, target, reference, atom_mask
    )
    np.testing.assert_allclose(
        terms["global_soft_lddt_crps"],
        terms["global_soft_lddt_crps_accuracy"]
        - .5 * terms["global_soft_lddt_crps_diversity"],
        atol=1e-6,
    )
    np.testing.assert_allclose(
        terms["soft_lddt_crps"],
        terms["soft_lddt_crps_accuracy"]
        - .5 * terms["soft_lddt_crps_diversity"],
        atol=1e-6,
    )
    expected_multiscale = np.mean([
        terms[f"soft_lddt_es_w{size}"] for size in MULTISCALE_WINDOWS
    ] + [terms["joint_soft_lddt_es"]])
    np.testing.assert_allclose(
        terms["multiscale_soft_lddt_es"], expected_multiscale, atol=1e-6
    )


def test_backbone_geometry_uses_link_and_atom_masks():
    ca = jnp.asarray([[0., 0., 0.], [3.8, 0., 0.], [7.6, 0., 0.]])
    offsets = jnp.asarray([[-1.2, .7, 0.], [0., 0., 0.], [1.3, .4, 0.], [2.1, 1., 0.]])
    reference = ca[None, :, None, :] + offsets[None, None]
    samples = jnp.zeros((1, 3, 3, 4, 3))
    samples = samples.at[:, :, 2].set(100.)
    target = jnp.zeros((1, 3, 4, 3))
    atom_mask = jnp.ones((1, 3, 4), dtype=bool)
    links = jnp.asarray([[True, False]])
    score, metrics = backbone_geometry_mae(
        samples, target, reference, atom_mask, links
    )
    np.testing.assert_allclose(score, 0., atol=1e-7)
    np.testing.assert_allclose(metrics["peptide_cn_mae"], 0., atol=1e-7)
    np.testing.assert_allclose(metrics["peptide_cn_sample_mae"], 0., atol=1e-7)
    np.testing.assert_allclose(metrics["ca_link_mae"], 0., atol=1e-7)


def test_backbone_geometry_penalizes_each_sample_across_valid_links():
    ca = jnp.asarray([[0., 0., 0.], [3.8, 0., 0.]])
    offsets = jnp.asarray([[-1.2, .7, 0.], [0., 0., 0.], [1.3, .4, 0.], [2.1, 1., 0.]])
    reference = ca[None, :, None, :] + offsets[None, None]
    samples = jnp.zeros((1, 3, 2, 4, 3)).at[:, 1:, 1, 0, 1].set(.5)
    target = jnp.zeros((1, 2, 4, 3))
    atom_mask = jnp.ones((1, 2, 4), dtype=bool)
    links = jnp.asarray([[True]])
    score, metrics = backbone_geometry_mae(
        samples, target, reference, atom_mask, links
    )
    assert score > 0.
    np.testing.assert_allclose(metrics["backbone_inter_geometry_mae"], score)


def test_exact_pae_macro_loss_is_finite_with_incomplete_atoms():
    ca = jnp.asarray([[0., 0., 0.], [3.8, 0., 0.], [7.4, 1., 0.]])
    offsets = jnp.asarray([[-1.2, .7, 0.], [0., 0., 0.], [1.3, .4, 0.], [2.1, 1., 0.]])
    reference = ca[None, :, None, :] + offsets[None, None]
    samples = jnp.zeros((1, 3, 3, 4, 3)).at[:, 1:, 1, 1, 1].set(.2)
    target = jnp.zeros((1, 3, 4, 3)).at[:, 1, 1, 2].set(.3)
    atom_mask = jnp.ones((1, 3, 4), dtype=bool).at[:, 2, 0].set(False)
    score, metrics = backbone_pair_pae_crps(
        samples, target, reference, atom_mask
    )
    assert np.isfinite(score)
    np.testing.assert_allclose(score, metrics["pair_pae_crps_macro"])


def test_joint_pae_score_uses_complete_masked_directional_matrix():
    ca = jnp.asarray([[0., 0., 0.], [3.8, 0., 0.], [7.4, 1., 0.]])
    offsets = jnp.asarray([[-1.2, .7, 0.], [0., 0., 0.], [1.3, .4, 0.], [2.1, 1., 0.]])
    reference = ca[None, :, None, :] + offsets[None, None]
    samples = jnp.zeros((1, 3, 3, 4, 3)).at[:, 1:, 1, 1, 1].set(.2)
    target = jnp.zeros((1, 3, 4, 3)).at[:, 1, 1, 2].set(.3)
    atom_mask = jnp.ones((1, 3, 4), dtype=bool).at[:, 2, 0].set(False)
    score, metrics = joint_backbone_pae_energy_score(
        samples, target, reference, atom_mask
    )
    assert np.isfinite(score)
    np.testing.assert_allclose(
        score,
        metrics["joint_pae_es_accuracy"] - .5 * metrics["joint_pae_es_diversity"],
        atol=1e-6,
    )
    assert np.isfinite(metrics["pair_pae_crps_macro"])
    np.testing.assert_allclose(
        metrics["global_pae_crps"],
        metrics["global_pae_crps_accuracy"]
        - .5 * metrics["global_pae_crps_diversity"],
        atol=1e-6,
    )
    for window_size in MULTISCALE_WINDOWS:
        prefix = f"pae_es_w{window_size}"
        np.testing.assert_allclose(
            metrics[prefix],
            metrics[f"{prefix}_accuracy"] - .5 * metrics[f"{prefix}_diversity"],
            atol=1e-6,
        )
    expected_multiscale = np.mean([
        metrics[f"pae_es_w{size}"] for size in MULTISCALE_WINDOWS
    ] + [metrics["joint_pae_es"]])
    np.testing.assert_allclose(
        metrics["multiscale_pae_es"], expected_multiscale, atol=1e-6
    )
    assert np.isfinite(metrics["pae_macro_rho"])


def test_peptide_sample_penalty_does_not_cancel_opposing_errors():
    reference = jnp.zeros((1, 2, 4, 3)).at[:, 1, :, 0].set(2.)
    samples = jnp.zeros((1, 2, 2, 4, 3))
    samples = samples.at[:, 0, 1, :, 0].set(-.5)
    samples = samples.at[:, 1, 1, :, 0].set(.5)
    _, metrics = backbone_geometry_mae(
        samples, jnp.zeros_like(reference), reference,
        jnp.ones((1, 2, 4), dtype=bool), jnp.ones((1, 1), dtype=bool),
    )
    np.testing.assert_allclose(metrics['peptide_cn_mae'], 0., atol=1e-6)
    np.testing.assert_allclose(metrics['peptide_cn_sample_mae'], .5, atol=1e-6)
