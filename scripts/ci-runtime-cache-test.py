import importlib.util
import pathlib
import stat
import tempfile
import unittest
import zipfile

spec = importlib.util.spec_from_file_location("cache", pathlib.Path(__file__).with_name("ci-runtime-cache.py"))
cache = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cache)

class CacheExtractionTests(unittest.TestCase):
    def archive(self, root, extra=None, omit=None):
        path = root / "artifact.zip"
        names = set(cache.REQUIRED)
        names.update(directory + "/fixture.json" for directory in cache.DIRECTORIES)
        names.add("canonical-runtime-payload/reveal-shards/01.json")
        with zipfile.ZipFile(path, "w") as z:
            for name in sorted(names - {omit}):
                z.writestr(name, "{}")
            if extra is not None:
                z.writestr(extra, "unsafe")
        return path

    def test_stages_only_expected_files(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp)
            cache.stage_artifact(self.archive(root), root / "staged")
            self.assertEqual((root / "staged/canonical-runtime-payload/player-index.json").read_text(), "{}")

    def test_rejects_paths_types_duplicates_and_missing_files(self):
        symlink = zipfile.ZipInfo("canonical-runtime-payload/link.json")
        symlink.create_system = 3
        symlink.external_attr = (stat.S_IFLNK | 0o777) << 16
        for extra in ["../outside.json", "canonical-universe/../outside.json",
                      "/canonical-universe/file.json", "canonical-universe/script.sh",
                      "canonical-universe\\file.json", "canonical-runtime-payload/player-index.json", symlink]:
            with self.subTest(extra=extra), tempfile.TemporaryDirectory() as temp:
                root = pathlib.Path(temp)
                with self.assertRaises(ValueError):
                    cache.stage_artifact(self.archive(root, extra=extra), root / "staged")
                self.assertFalse((root / "outside.json").exists())
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp)
            with self.assertRaises(ValueError):
                cache.stage_artifact(self.archive(root, omit="canonical-runtime-payload/player-index.json"), root / "staged")

if __name__ == "__main__":
    unittest.main()
