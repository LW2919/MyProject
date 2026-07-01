import os
from plugins.base import BasePlugin

class MusicPlugin(BasePlugin):

    def can_handle(self, user_input):
        return "音乐" in user_input or "播放" in user_input

    def run(self, user_input):
        print("🎵 正在为您拉起网易云音乐网页版...")
        # 直接调用底层的 xdg-open，并挂到后台运行
        os.system("xdg-open 'https://music.163.com' &")