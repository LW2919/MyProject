"""
用于前后端全链路测试的环境感知demo,利用 Python 的内置库动态获取当前真实的系统信息，有桌面环境（GUI）检测能力
"""

import os
import platform
import getpass

def get_env_info() -> dict:
    """
    获取真实的底层环境信息，供 AI 提示词模块判断工作路径和系统版本
    """
    try:
        current_os = f"{platform.system()} {platform.release()}"
        user = getpass.getuser()
        cwd = os.getcwd()
        
        # 检查是否存在 DISPLAY 或 WAYLAND_DISPLAY 环境变量
        # 如果存在，说明当前 Linux 运行了桌面环境；如果不存在，说明是纯命令行模式
        has_gui = bool(os.environ.get('DISPLAY') or os.environ.get('WAYLAND_DISPLAY'))
        
    except Exception as e:
        # 异常兜底
        current_os = "Linux"
        user = "unknown"
        cwd = "/tmp"
        has_gui = False

    return {
        "cwd": cwd,
        "os": current_os,
        "user": user,
        "has_gui": has_gui  # 将这个标志位传给你的前端
    }