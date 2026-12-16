import unittest
from compact_metadata import compact

class CompactTests(unittest.TestCase):
    def test_exact_tokens(self):
        raw = b'\xef\xbb\xbf{\r\n "text": "a b \\" c", "n": 0.1234567890123456789, "n": 1e-10 }'
        self.assertEqual(compact(raw), b'{"text":"a b \\" c","n":0.1234567890123456789,"n":1e-10}')

    def test_idempotent(self):
        data = b'["", "x\\\\", "\\u0020", 1, null]'
        self.assertEqual(compact(compact(data)), compact(data))

if __name__ == '__main__':
    unittest.main()
