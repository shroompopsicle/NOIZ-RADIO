import unittest
from aligner import align_lines, checked_url
class Tests(unittest.TestCase):
    def test_timed_words(self):
        r=align_lines('hello world\nmake some noise',[{'text':'hello','at':2.0},{'text':'world','at':2.7},{'text':'make','at':5},{'text':'some','at':5.4},{'text':'noise','at':6}],10)
        self.assertEqual(r[0]['at'],2.0);self.assertEqual(r[1]['at'],5);self.assertEqual(r[1]['words'][-1]['at'],6)
    def test_unreliable(self):
        with self.assertRaises(ValueError):align_lines('hello world',[{'text':'zzz','at':1}],10)
    def test_hosts(self):
        self.assertEqual(checked_url('https://cdn1.suno.ai/a.mp3','audio'),'https://cdn1.suno.ai/a.mp3')
        for x in ('https://evil.test/a.mp3','https://cdn1.suno.ai.evil.test/a.mp3','http://cdn1.suno.ai/a.mp3','https://cdn1.suno.ai:81/a.mp3'):
            with self.assertRaises(ValueError): checked_url(x,'audio')
if __name__=='__main__': unittest.main()
