from plugins.base import BasePlugin
import datetime

class CheckinPlugin(BasePlugin):

    def can_handle(self, user_input):
        return "打卡" in user_input

    def run(self, user_input):
        print(f"✅ 打卡成功 {datetime.datetime.now()}")