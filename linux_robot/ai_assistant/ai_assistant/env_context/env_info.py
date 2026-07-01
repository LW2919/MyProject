"""
L-SmartAgent 环境感知模块（增强稳定版）

功能：
1. 系统信息识别（OS / 发行版）
2. 用户与权限识别
3. 当前工作路径
4. 包管理器检测（apt/yum/dnf）
5. 图形界面多维检测（运行状态 / 安装状态 / 桌面类型）
6. Shell 环境检测
7. Python 运行环境
8. PATH 环境变量
9. 异常日志记录（保证系统鲁棒性）
"""

import os
import platform
import getpass
import shutil
import logging

# =========================
# 日志配置（工程化关键点）
# =========================
logging.basicConfig(
    level=logging.ERROR,
    format='[%(asctime)s] %(levelname)s: %(message)s'
)


# =========================
# 1. Linux发行版检测（更规范）
# =========================
def detect_distro():
    try:
        if os.path.exists("/etc/os-release"):
            with open("/etc/os-release") as f:
                for line in f:
                    if line.startswith("ID="):
                        return line.strip().split("=")[1].replace('"', '').lower()
        return "unknown"
    except Exception as e:
        logging.error(f"distro detect failed: {e}")
        return "unknown"


# =========================
# 2. 包管理器检测（真实能力检测）
# =========================
def detect_package_manager():
    try:
        if shutil.which("apt"):
            return "apt"
        elif shutil.which("dnf"):
            return "dnf"
        elif shutil.which("yum"):
            return "yum"
        return "unknown"
    except Exception as e:
        logging.error(f"package manager detect failed: {e}")
        return "unknown"


# =========================
# 3. GUI运行状态检测
# =========================
def is_gui_running():
    try:
        return bool(os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY"))
    except Exception as e:
        logging.error(f"gui running detect failed: {e}")
        return False


# =========================
# 4. GUI安装检测
# =========================
def is_gui_installed():
    try:
        desktop_programs = ["gnome-shell", "plasmashell", "xfce4-session"]
        return any(shutil.which(prog) for prog in desktop_programs)
    except Exception as e:
        logging.error(f"gui install detect failed: {e}")
        return False


# =========================
# 5. 桌面环境类型检测
# =========================
def detect_desktop_env():
    try:
        return os.environ.get("XDG_CURRENT_DESKTOP", "unknown").lower()
    except Exception as e:
        logging.error(f"desktop env detect failed: {e}")
        return "unknown"


# =========================
# 6. 主函数（核心入口）
# =========================
def get_env_info() -> dict:
    try:
        # ===== 基础信息 =====
        current_os = f"{platform.system()} {platform.release()}"
        user = getpass.getuser()
        cwd = os.getcwd()

        # ===== 权限检测 =====
        is_root = (os.geteuid() == 0)

        # ===== 发行版 & 包管理器 =====
        distro = detect_distro()
        pkg_manager = detect_package_manager()

        # ===== GUI三层检测 =====
        gui_running = is_gui_running()
        gui_installed = is_gui_installed()
        desktop_env = detect_desktop_env()

        # ===== 其他环境信息 =====
        python_version = platform.python_version()
        shell = os.environ.get("SHELL", "unknown")
        path_env = os.environ.get("PATH", "")

    except Exception as e:
        # ❗核心：记录错误但不中断系统
        logging.error(f"env detection failed: {e}")

        # 兜底返回
        return {
            "cwd": "/tmp",
            "os": "Linux",
            "user": "unknown",
            "is_root": False,

            "distro": "unknown",
            "package_manager": "unknown",

            "has_gui": False,
            "gui_installed": False,
            "desktop_env": "unknown",

            "shell": "unknown",
            "python_version": "unknown",
            "path": ""
        }

    # 正常返回
    return {
        "cwd": cwd,   #当前目录（你现在在哪个文件夹）
        "os": current_os,  #Linux 5.15
        "user": user,  #是不是管理员（超级重要）
        "is_root": is_root, 

        # ⭐核心增强
        "distro": distro,
        "package_manager": pkg_manager,

        # ⭐GUI三层检测
        "has_gui": gui_running,
        "gui_installed": gui_installed,
        "desktop_env": desktop_env,

        # ⭐扩展信息
        "shell": shell,
        "python_version": python_version,
        "path": path_env
    }