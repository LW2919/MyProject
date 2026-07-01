class BasePlugin:
    def can_handle(self, user_input):
        return False

    def run(self, user_input):
        pass