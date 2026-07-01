"""
用于前后端全链路测试的执行器demo，基于Linux系统的命令行工具实现。
【已全面融合 2.4 模块队友的 Executor 核心逻辑与机制】
"""

import os
import asyncio
import subprocess
import io
import contextlib
from typing import Tuple
# ==============================================================
# 1. wxy原来的插件引入逻辑（如果有的话），并增加了异常捕获以兼容未拉取插件代码的情况
# 增加 try-except 是因为wxy提到的“可能在我这个环境跑的通，别人跑不通”
# 这样即使大家本地还没拉取wxy的 plugins 文件夹，项目也不会直接崩溃报错
# ==============================================================
try:
    from plugins.music import MusicPlugin
    from plugins.checkin import CheckinPlugin
except ImportError:
    pass

# ==============================================================
# 2. wxy的 Executor 逻辑、机制、代码风格与规范
# 仅针对图形界面拉起需求，补充了 env 环境变量
# ==============================================================
class Executor:

    def __init__(self):
        self.plugins = []
        try:
            self.plugins = [
                MusicPlugin(),
                CheckinPlugin()
            ]
        except NameError:
            # 兼容未拉取插件代码的情况
            pass

    def try_plugin(self, user_input):
        for p in self.plugins:
            if p.can_handle(user_input):
                p.run(user_input)
                return True
        return False

    def run_shell(self, cmd: str):
        #加入完整的 GUI 穿透环境变量
        current_env = os.environ.copy()
        
        # 1. 指定屏幕
        current_env['DISPLAY'] = ':0'
        
        # 2. 获取当前用户的 UID (通常是 1000)
        uid = os.getuid()
        
        # 3. 补全 Wayland / DBus / X11 所需的核心提权环境变量
        current_env['XDG_RUNTIME_DIR'] = f'/run/user/{uid}'
        current_env['DBUS_SESSION_BUS_ADDRESS'] = f'unix:path=/run/user/{uid}/bus'
        current_env['XAUTHORITY'] = os.path.expanduser('~/.Xauthority')
        
        try:
            result = subprocess.run(
                cmd,
                shell=True,
                capture_output=True,
                text=True,
                env=current_env,  # 注入全套环境变量
                stdin=subprocess.DEVNULL #彻底封杀终端等待！强行剥夺命令的交互等待权
            )
            return result.stdout, result.stderr
        except Exception as e:
            return "", str(e)


# ==============================================================
# 3. 桥接层接口 (适配ui的 main.py)
# ==============================================================
async def run_linux_command(command: str) -> str:
    """
    单次异步执行 Linux 命令并返回结果。
    包装了队友的 Executor 类，向外提供与原先 linux_executor.py 一致的异步接口。
    """
    try:
        executor = Executor()
        
        # wxy的机制是同步阻塞的 subprocess.run，为了不卡死NiceGUI 前端，
        # 这里使用 run_in_executor 将其放入后台线程安全执行 (兼容 Python 3.8)。
        loop = asyncio.get_running_loop()
        stdout, stderr = await loop.run_in_executor(None, executor.run_shell, command)
        
        # 以下保留原有的终端结果组装逻辑，以便 2.5 模块依然能正常显示红框/蓝框
        result = stdout.strip() if stdout else ""
        error = stderr.strip() if stderr else ""
        
        if error and not result:
            return f"[终端报错]:\n{error}"
        elif error and result:
            return f"{result}\n[附加提示/警告]:\n{error}"
        
        return result if result else "[执行成功，无标准输出]"
        
    except Exception as e:
        return f"[系统调度异常]: {str(e)}"

def execute_plugin_if_matched(user_input: str) -> Tuple[bool, str]:
    """
    VIP 快速通道：检查是否有对应的插件。
    如果有，不调用 LLM，直接执行插件并捕获其 print 的终端输出。
    """
    # 这个是在文件顶部尝试导入的，如果没有拉取代码就不执行
    if 'Executor' not in globals():
        return False, ""
        
    executor = Executor()
    
    # 预检是否匹配
    matched = False
    for p in executor.plugins:
        if p.can_handle(user_input):
            matched = True
            break

    if not matched:
        return False, ""

    # 如果匹配了，执行它，并利用 redirect_stdout 截获队友的 print 输出
    f = io.StringIO()
    with contextlib.redirect_stdout(f):
        executor.try_plugin(user_input)
    
    # 拿到wxy原本打印在终端里的字符串
    output = f.getvalue().strip()
    return True, output