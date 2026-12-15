"""Reusable plotting and structure-visualisation helpers."""

from contextlib import contextmanager
from collections import Counter
from html import escape
from pathlib import Path

import matplotlib as mpl
import matplotlib.pyplot as plt
from matplotlib.lines import Line2D
import numpy as np

CHAIN_COLOUR = "#000000"
CONTEXT_COLOUR = "#848587"
HELIX_COLOUR = "#3CB371"
SHEET_COLOUR = "#4169E1"


@contextmanager
def latex_style(fontsize: int = 10, serif: bool = True):
    """Temporarily apply the project's LaTeX-based Matplotlib style."""
    previous = mpl.rcParams.copy()
    scale = fontsize / 10

    if serif:
        font_family = "serif"
        font_set = ["CMU Serif", "Computer Modern Roman"]
        extra_packages = ""
    else:
        font_family = "sans-serif"
        font_set = ["Computer Modern Sans Serif"]
        extra_packages = r"\usepackage{sansmath}\sansmath"

    mpl.rcParams.update(
        {
            "text.usetex": True,
            "font.family": font_family,
            f"font.{font_family}": font_set,
            "font.size": fontsize,
            "axes.labelsize": fontsize,
            "axes.titlesize": int(fontsize * 1.1),
            "legend.fontsize": int(9 * scale),
            "xtick.labelsize": int(9 * scale),
            "ytick.labelsize": int(9 * scale),
            "figure.dpi": 140,
            "savefig.dpi": 300,
            "lines.linewidth": 1.25,
            "axes.linewidth": 0.9,
            "mathtext.fontset": "cm",
            "text.latex.preamble": rf"""
            \usepackage{{amsmath}}
            \usepackage{{amssymb}}
            \usepackage{{bm}}
            \usepackage[T1]{{fontenc}}
            {extra_packages}
        """,
        }
    )

    try:
        yield
    finally:
        mpl.rcParams.update(previous)


def finish_axis(axis):
    """Apply the compact axis treatment used by the project figures."""
    axis.spines[["top", "right"]].set_visible(False)
    axis.tick_params(length=2.5, width=0.6, direction="in")


def save_figure(figure, run_dir, protein_id, plot_type, *, extension="pdf"):
    """Save a figure as ``<protein>_<plot-type>`` inside a run directory."""
    from pathlib import Path

    run_dir = Path(run_dir)
    run_dir.mkdir(parents=True, exist_ok=True)
    safe_type = plot_type.strip().lower().replace(" ", "_").replace("-", "_")
    path = run_dir / f"{protein_id.lower()}_{safe_type}.{extension.lstrip('.')}"
    figure.savefig(path, bbox_inches="tight")
    return path


def save_protein_view(view, run_dir, protein_id, view_type):
    """Save an interactive py3Dmol view using the protein naming convention."""
    from pathlib import Path

    run_dir = Path(run_dir)
    run_dir.mkdir(parents=True, exist_ok=True)
    safe_type = view_type.strip().lower().replace(" ", "_").replace("-", "_")
    path = run_dir / f"{protein_id.lower()}_{safe_type}.html"
    view.write_html(str(path))
    return path


def af3_structure_view(path, *, chain="A", width=600, height=460):
    """Build an AF3 view with the database's discrete pLDDT colours."""
    import py3Dmol

    model = Path(path).read_text()
    view = py3Dmol.view(width=width, height=height)
    view.addModel(model, "cif")
    data = structure_ca_chains(path)[chain]
    thresholds = (
        (0, 50, "#FF7D45"),
        (50, 70, "#FFDB13"),
        (70, 90, "#65CBF3"),
        (90, np.inf, "#0053D6"),
    )
    for lower, upper, colour in thresholds:
        selected = data["residue_numbers"][
            (data["plddt"] >= lower) & (data["plddt"] < upper)
        ]
        if len(selected):
            view.setStyle(
                {"chain": chain, "resi": selected.tolist()},
                {"cartoon": {"color": colour}},
            )
    view.zoomTo({"chain": chain})
    view.setBackgroundColor("white")
    return view


def py3dmol_snapshot(view):
    """Render a py3Dmol view off-screen and display only its PNG snapshot."""
    from IPython.display import HTML

    html = view._make_html()
    viewer_id = view.uniqueid
    html = html.replace(
        f'id="3dmolviewer_{viewer_id}"  style="position: relative;',
        f'id="3dmolviewer_{viewer_id}"  style="position: absolute; left: -10000px;',
        1,
    )
    html += f"""<img id="snapshot_{viewer_id}" alt="py3Dmol snapshot">
<script>
$3Dmolpromise.then(function() {{
  setTimeout(function() {{
    document.getElementById("snapshot_{viewer_id}").src = viewer_{viewer_id}.pngURI();
    document.getElementById("3dmolviewer_{viewer_id}").remove();
  }}, 500);
}});
</script>"""
    return HTML(html)


def _ca_pdb(coordinates):
    """Serialise a C-alpha trace as a minimal PDB model for py3Dmol."""
    lines = []
    for index, (x, y, z) in enumerate(np.asarray(coordinates), 1):
        lines.append(
            f"ATOM  {index:5d}  CA  ALA A{index:4d}    "
            f"{x:8.3f}{y:8.3f}{z:8.3f}  1.00  0.00           C"
        )
    return "\n".join((*lines, "END"))


def otd_ensemble_view(coordinate_samples, *, width=600, height=460, max_realisations=4):
    """Show transparent OTD realisations with their opaque mean in py3Dmol."""
    import py3Dmol

    samples = np.asarray(coordinate_samples)
    if len(samples) > max_realisations:
        indices = np.linspace(0, len(samples) - 1, max_realisations).round().astype(int)
        displayed = samples[indices]
    else:
        displayed = samples
    view = py3Dmol.view(width=width, height=height)
    sample_colours = ("#1b9e77", "#d95f02", "#7570b3", "#e7298a")
    for index, sample in enumerate(displayed):
        view.addCurve(
            {
                "points": [
                    dict(zip(("x", "y", "z"), map(float, point))) for point in sample
                ],
                "radius": 0.065,
                "color": sample_colours[index % len(sample_colours)],
                "opacity": 0.55,
            }
        )
    view.addCurve(
        {
            "points": [
                dict(zip(("x", "y", "z"), map(float, point)))
                for point in samples.mean(axis=0)
            ],
            "radius": 0.14,
            "color": "#07553d",
            "opacity": 1.0,
        }
    )
    view.zoomTo()
    view.setBackgroundColor("white")
    return view


def otd_sample_grid_view(
    coordinate_samples,
    target,
    *,
    template_path,
    prediction_indices,
    chain="A",
    k=4,
    width=1200,
    height=320,
):
    """Show a clean AF3 cartoon coloured by each OTD sample's true error."""
    import gemmi
    import py3Dmol

    samples = np.asarray(coordinate_samples)[:k]
    target = np.asarray(target)
    prediction_indices = np.asarray(prediction_indices)
    if len(samples) < k:
        raise ValueError(f"requested {k} samples, found {len(samples)}")
    if target.shape != samples.shape[1:]:
        raise ValueError(
            f"target shape {target.shape} does not match {samples.shape[1:]}"
        )
    errors = np.linalg.norm(samples - target[None], axis=-1)
    vmax = max(float(np.nanpercentile(errors, 95)), 1e-8)
    normalise = mpl.colors.Normalize(vmin=0, vmax=vmax, clip=True)
    error_map = mpl.colors.LinearSegmentedColormap.from_list(
        "true_error", ("#d9d9d9", "#b22222")
    )
    edges = np.linspace(0, vmax, 25)
    view = py3Dmol.view(width=width, height=height, viewergrid=(1, k), linked=True)
    for column, (sample, error) in enumerate(zip(samples, errors)):
        structure = gemmi.read_structure(str(template_path))
        residues = [
            residue
            for residue in structure[0][chain].get_polymer()
            if residue.find_atom("CA", "*") is not None
        ]
        residue_numbers = []
        for aligned_index, prediction_index in enumerate(prediction_indices):
            residue = residues[int(prediction_index)]
            for atom in residue:
                atom.b_iso = float(error[aligned_index])
            residue_numbers.append(residue.seqid.num)
        view.addModel(structure.make_pdb_string(), "pdb", viewer=(0, column))
        view.setStyle(
            {"chain": chain}, {"cartoon": {"color": "#f3faf4"}}, viewer=(0, column)
        )
        for bin_index, (low, high) in enumerate(zip(edges[:-1], edges[1:])):
            selected = [
                number
                for number, value in zip(residue_numbers, error)
                if low <= value < high
                or (bin_index == len(edges) - 2 and value >= high)
            ]
            if selected:
                colour = mpl.colors.to_hex(error_map(normalise((low + high) / 2)))
                view.setStyle(
                    {"chain": chain, "resi": selected},
                    {"cartoon": {"color": colour}},
                    viewer=(0, column),
                )
        view.zoomTo({"chain": chain}, viewer=(0, column))
        view.setBackgroundColor("white", viewer=(0, column))
    return view


def secondary_structure_ranges(path):
    """Read helix and sheet residue ranges from an mmCIF file."""
    import gemmi

    block = gemmi.cif.read_file(str(path)).sole_block()
    ranges = {}

    def add(kind, chain, start, end):
        try:
            start, end = int(start), int(end)
        except (TypeError, ValueError):
            return
        ranges.setdefault(chain, []).append((start, end, kind))

    helices = block.find(
        "_struct_conf.",
        [
            "conf_type_id",
            "beg_auth_asym_id",
            "beg_auth_seq_id",
            "end_auth_asym_id",
            "end_auth_seq_id",
        ],
    )
    for kind, start_chain, start, end_chain, end in helices:
        if start_chain == end_chain and str(kind).startswith("HELX"):
            add("helix", str(start_chain), start, end)
    sheets = block.find(
        "_struct_sheet_range.",
        ["beg_auth_asym_id", "beg_auth_seq_id", "end_auth_asym_id", "end_auth_seq_id"],
    )
    for start_chain, start, end_chain, end in sheets:
        if start_chain == end_chain:
            add("sheet", str(start_chain), start, end)
    return ranges


def structure_ca_chains(path):
    """Return C-alpha coordinates and secondary structure for every chain."""
    import gemmi

    structure = gemmi.read_structure(str(path))
    ranges = secondary_structure_ranges(path)
    chains = {}
    for chain in structure[0]:
        coordinates, residue_numbers, plddt = [], [], []
        for residue in chain.get_polymer():
            atom = residue.find_atom("CA", "*")
            if atom is not None:
                coordinates.append((atom.pos.x, atom.pos.y, atom.pos.z))
                residue_numbers.append(residue.seqid.num)
                plddt.append(atom.b_iso)
        if len(coordinates) > 1:
            secondary = np.full(len(coordinates), "coil", dtype=object)
            numbers = np.asarray(residue_numbers)
            for start, end, kind in ranges.get(chain.name, []):
                secondary[(numbers >= start) & (numbers <= end)] = kind
            chains[chain.name] = {
                "coordinates": np.asarray(coordinates),
                "secondary": secondary,
                "plddt": np.asarray(plddt),
                "residue_numbers": numbers,
            }
    return chains


def principal_projection(*coordinate_sets):
    """Project aligned 3D coordinate sets onto shared principal axes."""
    coordinates = np.concatenate(coordinate_sets)
    centre = coordinates.mean(axis=0)
    _, _, rotation = np.linalg.svd(coordinates - centre, full_matrices=False)
    return tuple((values - centre) @ rotation[:2].T for values in coordinate_sets)


def contiguous_runs(mask):
    padded = np.pad(np.asarray(mask, dtype=np.int8), (1, 1))
    changes = np.flatnonzero(np.diff(padded))
    return zip(changes[::2], changes[1::2])


def smooth_curve(points, samples_per_segment=6):
    """Interpolate a C-alpha trace with a Catmull-Rom spline."""
    points = np.asarray(points)
    if len(points) < 3:
        return points
    padded = np.vstack((points[0], points, points[-1]))
    t = np.linspace(0, 1, samples_per_segment, endpoint=False)[:, None]
    curves = []
    for index in range(len(points) - 1):
        p0, p1, p2, p3 = padded[index : index + 4]
        curves.append(
            0.5
            * (
                2 * p1
                + (-p0 + p2) * t
                + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t**2
                + (-p0 + 3 * p1 - 3 * p2 + p3) * t**3
            )
        )
    return np.vstack((*curves, points[-1:]))


def plot_backbone(
    axis, coordinates, *, colour=CHAIN_COLOUR, linewidth=0.8, alpha=1.0, zorder=1
):
    """Plot a possibly discontinuous projected C-alpha trace."""
    coordinates = np.asarray(coordinates)
    breaks = np.linalg.norm(np.diff(coordinates, axis=0), axis=1) > 5
    for segment in np.split(coordinates, np.flatnonzero(breaks) + 1):
        if len(segment) > 1:
            curve = smooth_curve(segment)
            axis.plot(
                curve[:, 0],
                curve[:, 1],
                color=colour,
                linewidth=linewidth,
                alpha=alpha,
                zorder=zorder,
                solid_capstyle="round",
                solid_joinstyle="round",
            )


def plot_chain(axis, coordinates, secondary, *, highlighted=True):
    """Plot a projected chain with secondary-structure accents."""
    base = CHAIN_COLOUR if highlighted else CONTEXT_COLOUR
    opacity = 0.6 if highlighted else 0.3
    plot_backbone(
        axis, coordinates, colour=base, linewidth=0.7, alpha=opacity, zorder=100
    )
    for kind, colour, width in (
        ("helix", HELIX_COLOUR, 2.0),
        ("sheet", SHEET_COLOUR, 3.1),
    ):
        for start, end in contiguous_runs(np.asarray(secondary) == kind):
            segment = coordinates[max(start - 1, 0) : min(end + 1, len(coordinates))]
            if len(segment) > 1:
                curve = smooth_curve(segment)
                axis.plot(
                    curve[:, 0],
                    curve[:, 1],
                    color=colour if highlighted else base,
                    linewidth=width,
                    alpha=opacity,
                    zorder=101,
                    solid_capstyle="round",
                    solid_joinstyle="round",
                )


def prepare_dataset_rows(rows, *, required_file_keys=None):
    """Add display-ready dataset metadata without mutating manifest rows."""
    if required_file_keys is None:
        required_file_keys = (
            "target_cif",
            "prediction_cif",
            "confidence_json",
            "embeddings_npz",
            "distogram_npz",
        )
    prepared = []
    for source in rows:
        row = dict(source)
        resolution = row.get("resolution_angstrom", "")
        row.update(
            length=len(row["sequence"]),
            resolution=float(resolution) if resolution else np.nan,
            release_day=row["release_date"][:10],
            complete=all(Path(row[key]).exists() for key in required_file_keys),
        )
        prepared.append(row)
    return prepared


def show_dataset_overview(
    rows,
    *,
    table_height="260px",
    summary_height="170px",
    columns=None,
):
    """Display the manifest and its compact dataset summary."""
    if columns is None:
        columns = (
            ("protein_id", "PDB"),
            ("split", "Split"),
            ("length", "Residues"),
            ("experimental_method", "Method"),
            ("resolution", "Resolution (Angstrom)"),
            ("release_day", "Release"),
            ("complete", "Complete"),
        )
    split_counts = Counter(row["split"] for row in rows)
    lengths = np.asarray([row["length"] for row in rows])
    resolutions = np.asarray([row["resolution"] for row in rows])
    summary = (
        {"Metric": "Proteins", "Value": len(rows)},
        {"Metric": "Complete", "Value": sum(row["complete"] for row in rows)},
        {
            "Metric": "Length: min / median / max",
            "Value": f"{lengths.min()} / {np.median(lengths):.0f} / {lengths.max()}",
        },
        {
            "Metric": "Median resolution",
            "Value": f"{np.nanmedian(resolutions):.2f} Angstrom",
        },
        {
            "Metric": "Splits",
            "Value": " | ".join(
                f"{name}: {count}" for name, count in split_counts.items()
            ),
        },
    )
    show_table(rows, columns, height=table_height)
    show_table(
        summary,
        (("Metric", "Metric"), ("Value", "Value")),
        height=summary_height,
    )


def plot_dataset_distributions(
    rows,
    *,
    output_dir,
    split_order=("train", "validation", "test"),
    fontsize=8,
    seed=0,
    show=True,
):
    """Plot dataset length and experimental-resolution distributions."""
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    split_order = tuple(
        name for name in split_order if any(row["split"] == name for row in rows)
    )
    valid = [row for row in rows if np.isfinite(row["resolution"])]
    methods = sorted({row["experimental_method"] for row in valid})
    method_markers = {
        "X-RAY DIFFRACTION": ".",
        "ELECTRON MICROSCOPY": "+",
        "ELECTRON CRYSTALLOGRAPHY": "^",
    }
    method_labels = {
        "X-RAY DIFFRACTION": "X-ray\ndiffraction",
        "ELECTRON MICROSCOPY": "Electron\nmicroscopy",
        "ELECTRON CRYSTALLOGRAPHY": "Electron\ncrystallography",
    }
    rng = np.random.default_rng(seed)
    figures = []

    with latex_style(fontsize=fontsize, serif=True):
        figure, axis = plt.subplots(
            figsize=(2 * 1.618, 2), constrained_layout=True
        )
        values_by_split = [
            [row["length"] for row in rows if row["split"] == split]
            for split in split_order
        ]
        positions = np.arange(len(split_order))
        violins = axis.violinplot(
            values_by_split,
            positions=positions,
            orientation="horizontal",
            widths=0.72,
            showmeans=False,
            showmedians=True,
            showextrema=False,
        )
        for position, values, body in zip(
            positions, values_by_split, violins["bodies"]
        ):
            body.set(facecolor="black", edgecolor="none", linewidth=0, alpha=0.22)
            axis.scatter(
                values,
                position + rng.normal(0, 0.055, len(values)),
                s=9,
                marker=".",
                color="black",
                edgecolor="none",
                linewidth=0.2,
                alpha=0.5,
                zorder=3,
            )
        violins["cmedians"].set(color="black", linewidth=0.7, zorder=4)
        axis.set_yticks(
            positions,
            [
                f"{split}\n($n={len(values)}$)"
                for split, values in zip(split_order, values_by_split)
            ],
        )
        axis.set(xlabel=r"$L$ (residues)", ylabel="")
        axis.invert_yaxis()
        axis.spines[["top", "right", "left"]].set_visible(False)
        axis.tick_params(axis="y", length=0)
        axis.tick_params(axis="x", length=2.5, width=0.6, direction="in")
        figure.savefig(output_dir / "length_distribution_by_split.pdf", bbox_inches="tight")
        figures.append(figure)
        if show:
            plt.show()

        resolution_by_method = [
            [row["resolution"] for row in valid if row["experimental_method"] == method]
            for method in methods
        ]
        figure, axis = plt.subplots(figsize=(2, 2), constrained_layout=True)
        box = axis.boxplot(
            resolution_by_method,
            tick_labels=[method_labels.get(method, method.title()) for method in methods],
            patch_artist=True,
            widths=0.3,
            showfliers=False,
            medianprops={"color": "black", "linewidth": 0.7},
            whiskerprops={"color": "black", "linewidth": 0.6},
            capprops={"color": "black", "linewidth": 0.6},
        )
        for index, (patch, method, values) in enumerate(
            zip(box["boxes"], methods, resolution_by_method), 1
        ):
            marker = method_markers.get(method, "D")
            patch.set(facecolor="black", alpha=0.3, edgecolor="none", linewidth=0)
            axis.scatter(
                index + rng.uniform(-0.08, 0.08, len(values)),
                values,
                s=18 if marker == "+" else 9,
                marker=marker,
                color="black",
                alpha=0.1,
                linewidths=1 if marker == "+" else 0.4,
            )
        axis.set(ylabel=r"Resolution [Angstrom]")
        plt.setp(
            axis.get_xticklabels(), rotation=20, ha="right", rotation_mode="anchor"
        )
        finish_axis(axis)
        figure.savefig(output_dir / "resolution_by_method.pdf", bbox_inches="tight")
        figures.append(figure)
        if show:
            plt.show()

        figure, axis = plt.subplots(figsize=(2, 2))
        for method in methods:
            selected = [row for row in valid if row["experimental_method"] == method]
            marker = method_markers.get(method, "D")
            axis.scatter(
                [row["length"] for row in selected],
                [row["resolution"] for row in selected],
                s=20 if marker == "+" else 11,
                marker=marker,
                color="black",
                linewidths=1 if marker == "+" else 0.3,
                alpha={"^": 1.0, ".": 0.2, "+": 0.6}.get(marker, 0.7),
                label=method_labels.get(method, method.title()),
            )
        axis.set(xlabel=r"$L$ (residues)", ylabel="Resolution [Angstrom]")
        axis.legend(
            frameon=False,
            fontsize=6,
            markerscale=0.85,
            ncol=3,
            loc="upper center",
            bbox_to_anchor=(0.5, -0.22),
            handletextpad=0.35,
            columnspacing=0.8,
        )
        finish_axis(axis)
        figure.savefig(output_dir / "length_vs_resolution.pdf", bbox_inches="tight")
        figures.append(figure)
        if show:
            plt.show()
    return tuple(figures)


def plot_structure_gallery(
    rows,
    *,
    output_path,
    split="train",
    count=16,
    columns=4,
    figsize=(7.2, 7.35),
    fontsize=7,
    show=True,
):
    """Plot length-stratified experimental structures from one split."""
    selected = sorted(
        (row for row in rows if row["split"] == split),
        key=lambda row: row["length"],
    )
    if not selected:
        raise ValueError(f"No rows found for split {split!r}")
    count = min(count, len(selected))
    indices = np.linspace(0, len(selected) - 1, count).round().astype(int)
    gallery_rows = [selected[index] for index in indices]
    row_count = int(np.ceil(count / columns))

    with latex_style(fontsize=fontsize, serif=True):
        figure, axes = plt.subplots(
            row_count, columns, figsize=figsize, constrained_layout=True, squeeze=False
        )
        for axis, row in zip(axes.flat, gallery_rows):
            chains = structure_ca_chains(row["target_cif"])
            names = tuple(chains)
            projected = principal_projection(
                *(chains[name]["coordinates"] for name in names)
            )
            for name, coordinates in zip(names, projected):
                plot_chain(
                    axis,
                    coordinates,
                    chains[name]["secondary"],
                    highlighted=name == row["target_chain"],
                )
            axis.set_title(
                rf'$\mathbf{{{row["protein_id"].upper()}}}$ | chain {row["target_chain"]}'
                + "\n"
                + rf'$L={row["length"]}$',
                fontsize=10,
                pad=2,
                loc="center",
                multialignment="center",
            )
            axis.set_aspect("equal", adjustable="datalim")
            axis.margins(0.5)
            axis.set_axis_off()
        for axis in axes.flat[count:]:
            axis.set_axis_off()
        figure.legend(
            handles=(
                Line2D([0], [0], color=CHAIN_COLOUR, lw=1.2, label="coil"),
                Line2D([0], [0], color=HELIX_COLOUR, lw=4, label=r"$\alpha$-helix"),
                Line2D([0], [0], color=SHEET_COLOUR, lw=3, label=r"$\beta$-strand"),
                Line2D([0], [0], color=CONTEXT_COLOUR, lw=1, label="other chains"),
            ),
            loc="outside lower center",
            ncol=4,
            frameon=False,
            fontsize=10,
        )
        output_path = Path(output_path)
        output_path.parent.mkdir(parents=True, exist_ok=True)
        figure.savefig(output_path, bbox_inches="tight")
        if show:
            plt.show()
    return figure


def plot_coloured_backbone(
    axis, coordinates, values, *, cmap="af3_plddt", vmin=0, vmax=100, linewidth=2.2
):
    """Plot a projected trace coloured segment-by-segment by residue values."""
    from matplotlib.collections import LineCollection

    coordinates, values = np.asarray(coordinates), np.asarray(values)
    segments = np.stack((coordinates[:-1], coordinates[1:]), axis=1)
    collection = LineCollection(
        segments,
        cmap=cmap,
        norm=mpl.colors.Normalize(vmin=vmin, vmax=vmax),
        linewidth=linewidth,
        capstyle="round",
    )
    collection.set_array((values[:-1] + values[1:]) / 2)
    axis.add_collection(collection)
    axis.autoscale_view()
    return collection


def register_af3_colormaps():
    """Register compact AF3-like pLDDT and green error colour maps."""
    from matplotlib.colors import LinearSegmentedColormap

    maps = {
        "af3_plddt": LinearSegmentedColormap.from_list(
            "af3_plddt",
            [(0, "#ff7d45"), (0.5, "#ffdb13"), (0.7, "#65cbf3"), (1, "#0053d6")],
        ),
        "otd_green": LinearSegmentedColormap.from_list(
            "otd_green", ["#f3faf4", "#a8ddb5", "#43a17a", "#07553d"]
        ),
    }
    for name, colour_map in maps.items():
        if name not in mpl.colormaps:
            mpl.colormaps.register(colour_map)


register_af3_colormaps()


def show_table(
    items,
    columns,
    height="260px",
    *,
    title=None,
    description=None,
    formatters=None,
    best_groups=(),
):
    """Display a plain, scrollable table with optional row-wise best values."""
    from IPython.display import HTML, display

    items = list(items)
    formatters = {} if formatters is None else formatters
    best = set()
    for row_index, item in enumerate(items):
        for keys, direction in best_groups:
            finite = [
                (key, float(item[key]))
                for key in keys
                if key in item and np.isfinite(item[key])
            ]
            if finite:
                optimum = (max if direction == "max" else min)(
                    value for _, value in finite
                )
                best.update(
                    (row_index, key) for key, value in finite if value == optimum
                )

    header = "".join(f"<th>{escape(label)}</th>" for _, label in columns)
    body_rows = []
    for row_index, item in enumerate(items):
        cells = []
        for key, _ in columns:
            value = item.get(key, "")
            shown = formatters.get(key, str)(value)
            text = escape(str(shown))
            if (row_index, key) in best:
                text = f"<strong>{text}</strong>"
            cells.append(f"<td>{text}</td>")
        body_rows.append("<tr>" + "".join(cells) + "</tr>")
    heading = f"<h4>{escape(title)}</h4>" if title else ""
    note = f'<p class="table-note">{escape(description)}</p>' if description else ""
    display(
        HTML(
            heading
            + note
            + f'<div class="scroll-table" style="max-height:{height};overflow:auto">'
            + f"<table><thead><tr>{header}</tr></thead><tbody>{''.join(body_rows)}</tbody></table>"
            + "</div><style>"
            + ".scroll-table table{border-collapse:collapse;width:100%;font:12px/1.25 system-ui;}"
            + ".scroll-table th,.scroll-table td{border:0;padding:4px 8px;text-align:left;}"
            + ".scroll-table thead th{position:sticky;top:0;background:#e5e7eb;color:#111827;font-weight:750;z-index:1;}"
            + ".scroll-table strong{font-weight:800;color:#fff;}"
            + ".table-note{font:12px/1.35 system-ui;margin:0 0 6px;}"
            + "</style>"
        )
    )


def plot_training_curves(run_dir, *, figsize=(22, 3.2), show=True):
    """Plot available train/validation curves, or skip a removed training log."""
    import csv

    run_dir = Path(run_dir)
    log_path = run_dir / "train_log.csv"
    if not log_path.is_file():
        print(f"Training curves skipped: {log_path} is not available")
        return None
    with log_path.open() as handle:
        training = list(csv.DictReader(handle))
    epochs = np.asarray([int(row["epoch"]) for row in training])
    best_epoch = int(
        min(training, key=lambda row: float(row["validation_scoring_objective"]))[
            "epoch"
        ]
    )
    if "multiscale_coordinate_es" in training[0]:
        candidates = (
            ("scoring_objective", "validation_scoring_objective", "Total objective"),
            (
                "multiscale_coordinate_es",
                "validation_multiscale_coordinate_es",
                "Multiscale coordinate ES",
            ),
            ("coordinate_es_w1", "validation_coordinate_es_w1", "Residue coordinate ES"),
            (
                "coordinate_es_global",
                "validation_coordinate_es_global",
                "Global coordinate ES",
            ),
            (
                "backbone_geometry_mae",
                "validation_backbone_geometry_mae",
                "Inter-residue geometry MAE",
            ),
            ("peptide_cn_mae", "validation_peptide_cn_mae", "Peptide C-N MAE"),
            ("ca_link_mae", "validation_ca_link_mae", "Cα-Cα link MAE"),
        )
    elif "soft_lddt_crps" in training[0]:
        candidates = (
            ("scoring_objective", "validation_scoring_objective", "Total objective"),
            (
                "joint_soft_lddt_es",
                "validation_joint_soft_lddt_es",
                "Joint soft-lDDT profile ES",
            ),
            ("soft_lddt_crps", "validation_soft_lddt_crps", "Soft-lDDT CRPS"),
            ("joint_residual_es", "validation_joint_residual_es", "Joint residual ES"),
            ("joint_pae_es", "validation_joint_pae_es", "Joint PAE matrix ES"),
            ("pair_pae_crps", "validation_pair_pae_crps", "PAE CRPS"),
            (
                "backbone_geometry_crps",
                "validation_backbone_geometry_crps",
                "Inter-residue geometry CRPS",
            ),
            ("peptide_cn_mae", "validation_peptide_cn_mae", "Peptide C-N MAE"),
            ("ca_link_mae", "validation_ca_link_mae", "Cα-Cα link MAE"),
        )
    else:
        candidates = (
            ("scoring_objective", "validation_scoring_objective", "Total objective"),
            ("base_energy_score", "validation_base_energy_score", "Base score"),
            (
                "plddt_proxy_energy_score",
                "validation_plddt_proxy_energy_score",
                "Soft-lDDT score",
            ),
            (
                "sample_pairwise_dispersion",
                "validation_sample_pairwise_dispersion",
                "Sample dispersion",
            ),
        )
    curves = [pair for pair in candidates if pair[0] in training[0] and pair[1] in training[0]]
    figure, axes = plt.subplots(
        1, len(curves), figsize=figsize, constrained_layout=True, squeeze=False
    )
    for axis, (train_key, validation_key, title) in zip(axes[0], curves):
        axis.plot(epochs, [float(row[train_key]) for row in training], label="Train")
        axis.plot(
            epochs,
            [float(row[validation_key]) for row in training],
            label="Validation",
        )
        axis.axvline(best_epoch, color="black", linestyle=":")
        axis.set(title=title, xlabel="Epoch")
        axis.grid(alpha=0.2)
    axes[0, 0].legend(frameon=False, fontsize=8)
    figure.suptitle(f"{run_dir.name} - best epoch {best_epoch}")
    if show:
        plt.show()
    return figure


def show_evaluation_tables(per_protein_rows, summary_rows, *, height="360px"):
    """Show AF3/OTD rank comparisons with the best value bolded per row."""
    per_protein = sorted(per_protein_rows, key=lambda row: row["protein_id"])
    number = lambda value: "-" if not np.isfinite(value) else f"{value:.3f}"
    show_table(
        per_protein,
        (
            ("protein_id", "Protein"),
            ("af3_lddt", "lDDT AF3"),
            ("otd_lddt", "lDDT OTD"),
            ("af3_pae", "PAE AF3"),
            ("otd_pae", "PAE OTD"),
        ),
        height=height,
        title="Per-protein Spearman correlations",
        formatters={key: number for key in ("af3_lddt", "otd_lddt", "af3_pae", "otd_pae")},
        best_groups=((('af3_lddt', 'otd_lddt'), 'max'), (('af3_pae', 'otd_pae'), 'max')),
    )
    win_rows = []
    for label, af3_key, otd_key in (
        ("lDDT error", "af3_lddt", "otd_lddt"),
        ("PAE", "af3_pae", "otd_pae"),
    ):
        comparisons = [
            (float(row[af3_key]), float(row[otd_key]))
            for row in per_protein
            if np.isfinite(row[af3_key]) and np.isfinite(row[otd_key])
        ]
        win_rows.append(
            {
                "metric": label,
                "otd_wins": sum(otd > af3 for af3, otd in comparisons),
                "af3_wins": sum(af3 > otd for af3, otd in comparisons),
                "ties": sum(af3 == otd for af3, otd in comparisons),
                "compared": len(comparisons),
            }
        )
    show_table(
        win_rows,
        (
            ("metric", "Metric"),
            ("otd_wins", "OTD wins"),
            ("af3_wins", "AF3 wins"),
            ("ties", "Ties"),
            ("compared", "Proteins compared"),
        ),
        height="150px",
        title="Per-protein Spearman wins",
    )
    summary = {row["metric"]: row for row in summary_rows}
    comparison = [
        {
            "metric": label,
            "af3": summary[af3_key]["between_protein_rho"],
            "otd": summary[otd_key]["between_protein_rho"],
        }
        for label, af3_key, otd_key in (
            ("lDDT error", "af3_lddt", "otd_lddt"),
            ("PAE", "af3_pae", "otd_pae"),
        )
    ]
    show_table(
        comparison,
        (("metric", "Metric"), ("af3", "AF3"), ("otd", "OTD")),
        height="150px",
        title="Between-protein correlation of mean errors",
        description="Spearman between protein means; distinct from mean within-protein Spearman. Values are correlations, not Angstroms.",
        formatters={"af3": number, "otd": number},
        best_groups=((('af3', 'otd'), 'max'),),
    )


def show_macro_statistics(summary_rows, *, height="260px"):
    """Show matching lDDT-error and PAE correlation summaries."""
    summary = {row["metric"]: row for row in summary_rows}
    number = lambda value: "-" if not np.isfinite(value) else f"{float(value):.3f}"
    statistics = (
        ("macro_rho", "Macro: mean within-protein Spearman"),
        ("pooled_rho", "Pooled"),
        ("between_protein_rho", "Between protein means"),
    )
    for title, af3_key, otd_key in (
        ("lDDT error correlations", "af3_lddt", "otd_lddt"),
        ("PAE correlations", "af3_pae", "otd_pae"),
    ):
        rows = [
            {
                "statistic": label,
                "af3": summary[af3_key][field],
                "otd": summary[otd_key][field],
            }
            for field, label in statistics
        ]
        show_table(
            rows,
            (("statistic", "Statistic"), ("af3", "AF3"), ("otd", "OTD")),
            height=height,
            title=title,
            formatters={"af3": number, "otd": number},
            best_groups=((("af3", "otd"), "max"),),
        )


def show_calibration_diagnostics(calibration, *, height="360px"):
    """Show per-protein and aggregate calibration diagnostics."""
    diagnostics = sorted(calibration["diagnostics"], key=lambda row: row["protein_id"])
    rows = [
        {
            "protein_id": row["protein_id"],
            "lddt_rho": row["lddt"]["consistency_rho"],
            "pae_rho": row["directional_pae"]["consistency_rho"],
            "lddt_z_mean": row["lddt"]["z_mean"],
            "lddt_z_variance": row["lddt"]["z_variance"],
        }
        for row in diagnostics
    ]
    number = lambda value: "-" if not np.isfinite(value) else f"{value:.3f}"
    numeric_keys = ("lddt_rho", "pae_rho", "lddt_z_mean", "lddt_z_variance")
    show_table(
        rows,
        (
            ("protein_id", "Protein"),
            ("lddt_rho", "lDDT rho(e_D,e_F)"),
            ("pae_rho", "PAE rho(e_D,e_F)"),
            ("lddt_z_mean", "lDDT mean z"),
            ("lddt_z_variance", "lDDT Var(z)"),
        ),
        height=height,
        title="OTD internal consistency and diagnostics",
        description="Internal consistency is Spearman rho(e_D,e_F) in the same observable space. Mean z diagnoses location; Var(z) diagnoses scale.",
        formatters={key: number for key in numeric_keys},
    )
    quantities = (
        ("lddt", "consistency_rho", "lDDT rho(e_D,e_F)"),
        ("directional_pae", "consistency_rho", "PAE rho(e_D,e_F)"),
        ("lddt", "z_mean", "lDDT mean z"),
        ("lddt", "z_variance", "lDDT Var(z)"),
    )
    summary = []
    for observable, key, label in quantities:
        values = np.asarray([row[observable][key] for row in diagnostics], dtype=float)
        summary.append(
            {
                "quantity": label,
                "mean": np.nanmean(values),
                "median": np.nanmedian(values),
                "sd": np.nanstd(values),
            }
        )
    show_table(
        summary,
        (("quantity", "Quantity"), ("mean", "Mean"), ("median", "Median"), ("sd", "SD")),
        height="200px",
        title="Diagnostic summary across proteins",
        formatters={key: number for key in ("mean", "median", "sd")},
    )


def plot_observable_calibration(calibration, *, output_path=None, show=True):
    """Plot macro quantile calibration for the three evaluated observables."""
    labels = {
        "lddt_error": "CA lDDT error (hard thresholds, truth contacts)",
        "directional_pae": "directional PAE (N-CA-C frame)",
    }
    figure, axes = plt.subplots(1, 2, figsize=(9, 3.4), constrained_layout=True)
    for axis, (name, label) in zip(axes, labels.items()):
        curve = calibration[name]
        axis.plot([0, 1], [0, 1], color=".5", linestyle=":", label="Ideal")
        axis.plot(
            curve["levels"],
            curve["macro"],
            color="black",
            label=f'macro ECE={curve["macro_ece"]:.3f}; PIT ECE={curve["pit_ece"]:.3f}',
        )
        axis.fill_between(
            curve["levels"], curve["ci_low"], curve["ci_high"], color="black", alpha=0.12
        )
        axis.set(
            title=label,
            xlabel="Nominal quantile",
            ylabel="Empirical CDF",
            xlim=(0, 1),
            ylim=(0, 1),
        )
        axis.legend(frameon=False, fontsize=8)
    if output_path is not None:
        output_path = Path(output_path)
        output_path.parent.mkdir(parents=True, exist_ok=True)
        figure.savefig(output_path, bbox_inches="tight")
    if show:
        plt.show()
    return figure


def _lddt_signals(path, manifest_row, *, num_samples):
    from af3_otd.geometry.confidence import ca_lddt_error_profile
    from af3_otd.geometry.evaluation import _af3_confidence

    with np.load(path) as archive:
        samples = np.asarray(archive["coordinate_samples"][:num_samples])
        reference = np.asarray(archive["x_pred"])
        target = np.asarray(archive["x_true"])
        mask = np.asarray(archive["backbone_atom_mask"][:, 1], bool) if "backbone_atom_mask" in archive else None
    sample_values, sample_support = ca_lddt_error_profile(reference, samples, mask=mask)
    observed, target_support = ca_lddt_error_profile(reference, target, mask=mask)
    valid = sample_support.all(axis=0) & target_support
    native_plddt, _ = _af3_confidence(manifest_row, manifest_row["protein_id"])
    return (
        np.where(valid, observed, np.nan),
        np.where(valid, np.nanmean(sample_values, axis=0), np.nan),
        np.where(valid, 1.0 - native_plddt / 100.0, np.nan),
        valid,
    )


def plot_difficult_protein_profiles(
    per_protein_rows,
    sample_paths,
    manifest,
    *,
    num_samples=128,
    temperature=0.1,
    preferred_proteins=(),
    count=6,
    output_path=None,
    show=True,
):
    """Plot proteins where OTD loses most against AF3, plus requested examples."""
    protein_rows = {row["protein_id"]: row for row in per_protein_rows}
    ordered = sorted(
        protein_rows,
        key=lambda protein_id: protein_rows[protein_id]["otd_lddt"]
        - protein_rows[protein_id]["af3_lddt"],
    )
    selected = list(
        dict.fromkeys(
            ordered[:4]
            + [protein_id for protein_id in preferred_proteins if protein_id in protein_rows]
        )
    )[:count]
    path_by_id = {path.stem.split("_", 1)[-1]: path for path in sample_paths}
    figure, axes = plt.subplots(
        len(selected),
        1,
        figsize=(11, 2.3 * len(selected)),
        constrained_layout=True,
        squeeze=False,
    )
    for axis, protein_id in zip(axes[:, 0], selected):
        observed, otd, af3, _ = _lddt_signals(
            path_by_id[protein_id],
            manifest[protein_id],
            num_samples=num_samples,
        )
        axis.plot(observed, color="black", linewidth=1.4, label="Observed 1-lDDT")
        axis.plot(otd, color="#2563eb", linewidth=1, label="OTD expected 1-lDDT")
        axis.plot(
            af3,
            color="#dc2626",
            linewidth=1,
            alpha=0.8,
            label="AF3 native 1-pLDDT",
        )
        axis.set(title=protein_id, ylabel="lDDT error", ylim=(-0.03, 1.03))
        axis.grid(alpha=0.18)
    axes[-1, 0].set_xlabel("Residue index")
    axes[0, 0].legend(ncol=3, frameon=False, fontsize=8)
    if output_path is not None:
        output_path = Path(output_path)
        output_path.parent.mkdir(parents=True, exist_ok=True)
        figure.savefig(output_path, bbox_inches="tight")
    if show:
        plt.show()
    return figure


def show_conditional_contribution(
    sample_paths,
    manifest,
    *,
    num_samples=128,
    temperature=0.1,
    height="360px",
):
    """Show partial rank correlation of OTD with error conditional on AF3."""
    from scipy.stats import pearsonr, rankdata

    rows = []
    for path in sample_paths:
        protein_id = path.stem.split("_", 1)[-1]
        observed, otd, af3, valid = _lddt_signals(
            path,
            manifest[protein_id],
            num_samples=num_samples,
        )
        valid &= np.isfinite(observed) & np.isfinite(otd) & np.isfinite(af3)
        observed_rank, otd_rank, af3_rank = map(
            rankdata, (observed[valid], otd[valid], af3[valid])
        )
        design = np.column_stack((np.ones(valid.sum()), af3_rank))
        otd_extra = otd_rank - design @ np.linalg.lstsq(
            design, otd_rank, rcond=None
        )[0]
        observed_extra = observed_rank - design @ np.linalg.lstsq(
            design, observed_rank, rcond=None
        )[0]
        rows.append(
            {
                "protein_id": protein_id,
                "partial_rho": pearsonr(otd_extra, observed_extra).statistic,
            }
        )
    rows.sort(key=lambda row: row["protein_id"])
    rows.append(
        {
            "protein_id": "Aggregate",
            "partial_rho": np.nanmean([row["partial_rho"] for row in rows]),
        }
    )
    show_table(
        rows,
        (("protein_id", "Protein"), ("partial_rho", "Partial rank correlation")),
        height=height,
        title="OTD contribution conditional on AF3",
        description="Partial rank correlation between OTD and observed lDDT error after regressing both ranks on native AF3 confidence.",
        formatters={"partial_rho": lambda value: f"{value:.3f}"},
    )


def show_checkpoint_comparison(checkpoint_results, *, height="220px"):
    """Show best/last ranking and calibration summaries."""
    metrics = {
        checkpoint: {row["metric"]: row for row in result["summary"]}
        for checkpoint, result in checkpoint_results.items()
    }
    rank_rows = []
    comparisons = [("lDDT", "af3_lddt", "otd_lddt"), ("PAE", "af3_pae", "otd_pae")]
    if all("otd_plddt_proxy" in metrics[name] for name in ("best", "last")):
        comparisons.append(("lDDT proxy", "af3_lddt", "otd_plddt_proxy"))
    for label, af3_key, otd_key in comparisons:
        af3 = metrics["best"][af3_key]["macro_rho"]
        best = metrics["best"][otd_key]["macro_rho"]
        last = metrics["last"][otd_key]["macro_rho"]
        rank_rows.append({"metric": label, "af3": af3, "best": best, "last": last, "delta": last - best})
    number = lambda value: f"{value:.4f}"
    show_table(
        rank_rows,
        (("metric", "Macro Spearman"), ("af3", "AF3"), ("best", "OTD best"), ("last", "OTD last"), ("delta", "Last - best")),
        height=height,
        title="Checkpoint ranking comparison",
        formatters={key: number for key in ("af3", "best", "last", "delta")},
        best_groups=((('af3', 'best', 'last'), 'max'),),
    )
    calibration_keys = (
        "macro_ece", "aggregate_ece", "mean_signed_coverage_error",
        "median_protein_ece", "p90_protein_ece", "radial_pit_ece",
        "radial_scale_error_rho",
    )
    calibration_rows = []
    for key in calibration_keys:
        best = checkpoint_results["best"]["calibration"][key]
        last = checkpoint_results["last"]["calibration"][key]
        calibration_rows.append({"metric": key, "best": best, "last": last, "delta": last - best})
    show_table(
        calibration_rows,
        (("metric", "Test calibration"), ("best", "Best"), ("last", "Last"), ("delta", "Last - best")),
        height=height,
        title="Checkpoint calibration comparison",
        formatters={key: number for key in ("best", "last", "delta")},
    )


def plot_checkpoint_coverage(checkpoint_results, *, output_dir=None, show=True):
    """Plot best/last coverage curves and per-protein ECE distributions."""
    figures = []
    figure, axis = plt.subplots(figsize=(4.2, 3.4), constrained_layout=True)
    axis.plot([0, 1], [0, 1], color="black", linestyle=":", label="Ideal")
    for checkpoint, colour, style in (("best", "black", "-"), ("last", "0.45", "--")):
        coverage = checkpoint_results[checkpoint]["coverage"]
        axis.plot(coverage["levels"], coverage["macro"], color=colour, linestyle=style,
                  label=f'{checkpoint}: macro ECE={coverage["protein_ece"].mean():.3f}')
        axis.fill_between(coverage["levels"], coverage["ci_low"], coverage["ci_high"], color=colour, alpha=0.12)
    axis.set(xlabel="Nominal coverage", ylabel="Empirical coverage", xlim=(0.48, 0.97), ylim=(0, 1))
    axis.legend(frameon=False, fontsize=8)
    figures.append(figure)
    if output_dir is not None:
        output_dir = Path(output_dir); output_dir.mkdir(parents=True, exist_ok=True)
        figure.savefig(output_dir / "best_last_coverage.pdf", bbox_inches="tight")
    if show: plt.show()

    figure, axis = plt.subplots(figsize=(4.2, 2.6), constrained_layout=True)
    for checkpoint, colour, style in (("best", "black", "-"), ("last", "0.45", "--")):
        axis.hist(checkpoint_results[checkpoint]["coverage"]["protein_ece"], bins=np.linspace(0, 1, 16),
                  histtype="step", color=colour, linestyle=style, label=checkpoint)
    axis.set(xlabel="ECE per test protein", ylabel="Proteins"); axis.legend(frameon=False)
    figures.append(figure)
    if output_dir is not None:
        figure.savefig(output_dir / "best_last_protein_ece.pdf", bbox_inches="tight")
    if show: plt.show()
    return tuple(figures)


def show_geometry_audit(geometry_audit, *, height="260px", worst_count=12):
    """Show compact geometry summaries and the worst generated structures."""
    sources = ("AF3", "Experiment", "best", "last")
    summary = {row["source"]: row for row in geometry_audit["summary"]}
    specifications = (
        ("trans_band_outlier_fraction", "Outside trans spacing band [% links]", 100),
        ("gross_bond_outlier_fraction", "Gross spacing distortion [% links]", 100),
        ("clashes_per_100_residues", "Nonlocal overlaps / 100 residues", 1),
        ("angle_screen_outlier_fraction", "Broad virtual-angle screen [% angles]", 100),
        ("gross_geometry_flag", "Realisations with any gross flag [%]", 100),
        ("nonfinite_fraction", "Nonfinite residues [%]", 100),
        ("rg_ratio_to_af3", "Radius of gyration / AF3", 1),
    )
    rows = [{"metric": label, **{source: summary[source][key] * factor for source in sources}}
            for key, label, factor in specifications]
    number = lambda value: f"{value:.3f}"
    show_table(rows, (("metric", "Macro test diagnostic"), *((source, source) for source in sources)),
               height=height, title="Physical consistency summary",
               formatters={source: number for source in sources})
    worst = sorted((row for row in geometry_audit["per_protein"] if row["source"] in ("best", "last")),
                   key=lambda row: (row["gross_bond_outlier_fraction"], row["clashes_per_100_residues"]), reverse=True)[:worst_count]
    display_rows = [{"protein_id": row["protein_id"], "source": row["source"],
                     "gross": 100 * row["gross_bond_outlier_fraction"],
                     "clashes": row["clashes_per_100_residues"], "rg": row["rg_ratio_to_af3"]} for row in worst]
    show_table(display_rows, (("protein_id", "Protein"), ("source", "Checkpoint"), ("gross", "Gross spacing [%]"),
                              ("clashes", "Overlaps / 100 residues"), ("rg", "Rg / AF3")),
               height=height, title="Worst generated geometries",
               formatters={key: number for key in ("gross", "clashes", "rg")})


def plot_matrix(
    matrix, *, axis=None, cmap="otd_green", colourbar_label=None, vmin=None, vmax=None
):
    if axis is None:
        _, axis = plt.subplots(figsize=(3.2, 3))

    image = axis.imshow(
        matrix,
        origin="lower",
        cmap=cmap,
        vmin=vmin,
        vmax=vmax,
        interpolation="none",
    )

    length = matrix.shape[0]
    ticks = np.linspace(0, length - 1, 5, dtype=int)
    axis.set_xticks(ticks, ticks + 1)
    axis.set_yticks(ticks, ticks + 1)
    axis.tick_params(top=True, right=True, direction="in")

    colourbar = axis.figure.colorbar(image, ax=axis, fraction=0.046, pad=0.04)
    if colourbar_label:
        colourbar.set_label(colourbar_label)

    return axis, image


def plot_profile(
    values,
    *,
    axis=None,
    label=None,
    colour="black",
    alpha=1.0,
    ylabel=None,
    linestyle="-",
):
    """Plot a per-residue profile."""
    if axis is None:
        _, axis = plt.subplots(figsize=(5, 2.4))

    axis.plot(
        np.arange(1, len(values) + 1),
        values,
        color=colour,
        alpha=alpha,
        label=label,
        linewidth=0.7,
        linestyle=linestyle,
    )
    axis.set(xlabel="Residue", ylabel=ylabel)
    axis.spines[["top", "right"]].set_visible(True)
    axis.tick_params(
        top=True,
        right=True,
        direction="in",
        labeltop=False,
        labelright=False,
    )
    axis.set_xlim(1, len(values) + 1)
    return axis


def plot_ensemble(
    axis,
    coordinate_samples,
    *,
    mean_colour="#07553d",
    sample_colour="#43a17a",
    sample_alpha=0.08,
):
    """Plot projected realisations transparently and their mean opaquely."""
    samples = np.asarray(coordinate_samples)
    projected = principal_projection(*samples)
    for sample in projected:
        plot_backbone(
            axis, sample, colour=sample_colour, linewidth=0.55, alpha=sample_alpha
        )
    plot_backbone(
        axis,
        np.mean(projected, axis=0),
        colour=mean_colour,
        linewidth=2.0,
        alpha=1.0,
        zorder=10,
    )
    axis.set_aspect("equal", adjustable="datalim")
    axis.set_axis_off()
    return projected


def scatter_correlation(
    left,
    right,
    *,
    axis=None,
    xlabel=None,
    ylabel=None,
    max_points=20_000,
    seed=0,
):
    """Plot a sampled correlation cloud and report Spearman's rho."""
    from scipy.stats import spearmanr

    left, right = np.asarray(left).ravel(), np.asarray(right).ravel()
    valid = np.isfinite(left) & np.isfinite(right)
    left, right = left[valid], right[valid]
    rho = float(spearmanr(left, right).statistic) if len(left) > 2 else np.nan
    if len(left) > max_points:
        selected = np.random.default_rng(seed).choice(
            len(left), max_points, replace=False
        )
        plot_left, plot_right = left[selected], right[selected]
    else:
        plot_left, plot_right = left, right
    if axis is None:
        _, axis = plt.subplots(figsize=(3, 3))
    axis.scatter(
        plot_left, plot_right, s=5, alpha=0.15, color="black", edgecolors="none"
    )
    axis.set_aspect("equal", adjustable="datalim")
    axis.set(xlabel=xlabel, ylabel=ylabel, title=rf"Spearman $\rho={rho:.2f}$")
    finish_axis(axis)
    return axis, rho


def plot_error_sensitivity_summary(
    sensitivity, error, *, max_points=20_000, bins=30, seed=0
):
    """Compare sensitivity and error distributions, calibration and rank correlation."""
    from scipy.stats import spearmanr

    sensitivity = np.asarray(sensitivity).ravel()
    error = np.asarray(error).ravel()
    valid = np.isfinite(sensitivity) & np.isfinite(error)
    sensitivity, error = sensitivity[valid], error[valid]
    if not len(sensitivity):
        raise ValueError("no finite sensitivity/error pairs")

    figure, axes = plt.subplots(1, 3, figsize=(9, 2.7), constrained_layout=True)
    axes[0].hist(sensitivity, bins=bins, color="#7f7f7f", alpha=0.85)
    axes[0].set(xlabel=r"Sensitivity $\epsilon_D$", ylabel="Count")
    axes[1].hist(error, bins=bins, color="#b22222", alpha=0.85)
    axes[1].set(xlabel=r"Observed error $\epsilon_F$", ylabel="Count")

    rng = np.random.default_rng(seed)
    if len(sensitivity) > max_points:
        selected = rng.choice(len(sensitivity), max_points, replace=False)
    else:
        selected = np.arange(len(sensitivity))
    axes[2].scatter(
        sensitivity[selected],
        error[selected],
        s=5,
        alpha=0.12,
        color="#555555",
        edgecolors="none",
    )
    limit = max(np.nanpercentile(sensitivity, 99), np.nanpercentile(error, 99))
    axes[2].plot(
        (0, limit),
        (0, limit),
        color="#b22222",
        linewidth=0.8,
        linestyle="--",
        alpha=0.7,
    )
    edges = np.unique(np.quantile(sensitivity, np.linspace(0, 1, 11)))
    centres, means = [], []
    for index, (low, high) in enumerate(zip(edges[:-1], edges[1:])):
        selected_bin = (sensitivity >= low) & (
            sensitivity <= high if index == len(edges) - 2 else sensitivity < high
        )
        if selected_bin.any():
            centres.append(np.mean(sensitivity[selected_bin]))
            means.append(np.mean(error[selected_bin]))
    axes[2].plot(centres, means, color="black", marker="o", markersize=3, linewidth=1.2)
    rho = float(spearmanr(sensitivity, error).statistic) if len(error) > 2 else np.nan
    axes[2].set(
        xlabel=r"Sensitivity $\epsilon_D$",
        ylabel=r"Observed error $\epsilon_F$",
        title=rf"Spearman $\rho={rho:.2f}$",
        xlim=(0, limit),
        ylim=(0, limit),
    )
    for axis in axes:
        finish_axis(axis)
    return figure, axes, rho
