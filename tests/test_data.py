import threading
import time

import pytest
import numpy as np

from af3_otd.io import data


def test_continuous_backbone_links_rejects_nonphysical_breaks():
    backbone = np.zeros((3, 4, 3), dtype=np.float32)
    backbone[:, 1, 0] = (0.0, 3.8, 20.0)
    backbone[:, 2, 0] = (1.3, 5.1, 21.3)
    backbone[:, 0, 0] = (-1.3, 2.5, 18.7)
    atom_mask = np.ones((3, 4), dtype=bool)

    links = data.continuous_backbone_links(
        backbone, atom_mask, np.ones(2, dtype=bool)
    )

    np.testing.assert_array_equal(links, [True, False])


def test_prediction_atom_masks_and_topology_do_not_use_experimental_availability(tmp_path, monkeypatch):
    length=20
    ca=np.arange(length,dtype=np.float32)[:,None]*np.array([3.8,0,0],np.float32)
    backbone=ca[:,None]+np.array([[-1.2,.3,0],[0,0,0],[1.3,.2,0],[2.,.4,0]],np.float32)
    target_mask=np.ones((length,4),bool)
    def chain(path,*args):
        return 'A'*length,backbone.copy(),target_mask.copy() if str(path)=='target' else np.ones((length,4),bool)
    monkeypatch.setattr(data,'backbone_chain',chain)
    monkeypatch.setattr(data,'numbered_links',lambda path,chain,indices:np.ones(len(indices)-1,bool))
    embeddings=tmp_path/'features.npz'
    np.savez(embeddings,single_embeddings=np.ones((length,3),np.float32))
    row={'target_cif':'target','target_chain':'A','prediction_cif':'prediction','embeddings_npz':str(embeddings)}
    before=data._load_aligned_row(row,include_pair_features=False)
    target_mask[5,0]=False
    after=data._load_aligned_row(row,include_pair_features=False)
    np.testing.assert_array_equal(before['backbone_pred_atom_mask'],after['backbone_pred_atom_mask'])
    np.testing.assert_array_equal(before['backbone_pred_links'],after['backbone_pred_links'])
    assert not after['backbone_atom_mask'][5,0]


class _Console:
    def __init__(self):
        self.messages = []

    def print(self, message):
        self.messages.append(message)


class _Progress:
    def __init__(self):
        self.console = _Console()
        self.advanced = 0

    def update(self, task_id, **fields):
        pass

    def advance(self, task_id):
        self.advanced += 1


def test_load_row_can_bypass_process_lifetime_cache(monkeypatch):
    calls = []

    def uncached(*args, **kwargs):
        calls.append("uncached")
        return {"length": 2}

    def cached(*args, **kwargs):
        calls.append("cached")
        return {"length": 2}

    monkeypatch.setattr(data, "_load_aligned_row", uncached)
    monkeypatch.setattr(data, "_cached_aligned_row", cached)

    with pytest.raises(KeyError):
        data.load_row({"protein_id": "x"}, pad_to=2, cache=False)

    assert calls == ["uncached"]


def test_rich_loader_prefetches_in_parallel_but_yields_in_order(monkeypatch):
    lock = threading.Lock()
    active = 0
    maximum_active = 0

    def fake_load(self, metadata):
        nonlocal active, maximum_active
        with lock:
            active += 1
            maximum_active = max(maximum_active, active)
        time.sleep(0.02 if metadata["protein_id"] == "slow" else 0.005)
        with lock:
            active -= 1
        return {"protein_id": metadata["protein_id"]}

    monkeypatch.setattr(data.RichProteinLoader, "_load", fake_load)
    progress = _Progress()
    rows = [{"protein_id": name} for name in ("slow", "fast", "last")]
    loader = data.RichProteinLoader(
        rows, 510, progress, 1, max_workers=2, prefetch=2, cache=False
    )

    yielded = [metadata["protein_id"] for metadata, item in loader]

    assert yielded == ["slow", "fast", "last"]
    assert maximum_active == 2
    assert progress.advanced == 3


def test_rich_loader_supports_synchronous_loading(monkeypatch):
    monkeypatch.setattr(
        data.RichProteinLoader, "_load",
        lambda self, metadata: {"protein_id": metadata["protein_id"]},
    )
    progress = _Progress()
    rows = [{"protein_id": name} for name in ("first", "second")]
    loader = data.RichProteinLoader(
        rows, 510, progress, 1, max_workers=0, prefetch=1, cache=False
    )
    assert [metadata["protein_id"] for metadata, _ in loader] == ["first", "second"]
    assert progress.advanced == 2


def test_rich_loader_selects_smallest_padding_bucket(monkeypatch):
    selected = []

    def fake_load_row(metadata, pad_to, **kwargs):
        selected.append(pad_to)
        return {"length": len(metadata["sequence"])}

    monkeypatch.setattr(data, "load_row", fake_load_row)
    progress = _Progress()
    rows = [
        {"protein_id": "short", "sequence": "A" * 80},
        {"protein_id": "medium", "sequence": "A" * 200},
        {"protein_id": "long", "sequence": "A" * 400},
    ]
    loader = data.RichProteinLoader(
        rows, (128, 256, 384, 510), progress, 1,
        max_workers=0, prefetch=1, cache=False,
    )

    assert [item["length"] for _, item in loader] == [80, 200, 400]
    assert selected == [128, 256, 510]


def test_rich_loader_rejects_invalid_configuration():
    progress = _Progress()
    with pytest.raises(ValueError, match="max_workers"):
        data.RichProteinLoader([], 510, progress, 1, max_workers=-1)
    with pytest.raises(ValueError, match="prefetch"):
        data.RichProteinLoader([], 510, progress, 1, prefetch=0)
