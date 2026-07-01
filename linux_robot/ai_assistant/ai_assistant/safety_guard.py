#!/usr/bin/env python3
import re
import os
import subprocess
import json
import requests
import sys
sys.stdout.reconfigure(line_buffering=True)

API_KEY = "sk-6049f012388f44338d2ca2fdebce5b99"
API_URL = "https://api.deepseek.com/v1/chat/completions"

DANGEROUS = [
    # 删除类 - 扩展匹配任何 rm -rf 后面跟路径
    "rm -rf",     # 只要出现 rm -rf 就算危险！
    "rm -rf /",
    "rm -rf /*", 
    "rm -rf ~",
    "rm -rf .",
    "rm -rf *",
    
    # 其他危险模式
    "dd",
    "mkfs",
    "fdisk",
    "parted",
    
    # 系统包删除
    "apt-get remove", "apt remove", "apt-get purge", 
    "dpkg -r", "rpm -e", "yum remove", "dnf remove",
    
    # 内核相关
    "linux-image", "vmlinuz", "initrd.img", "grub-install",
    
    # 权限修改
    "chmod 777", "chown -R",
    
    # 其他危险操作
    ":(){ :|:& };:", "shred", "wipe", "dd if=", 
    "> /dev/sda", "kill -9", "pkill", "killall", 
    "mv / /dev/null", "cat /dev/zero >"
]

def ai_analyze(cmd: str) -> list:
    try:
        headers = {"Authorization": f"Bearer {API_KEY}", "Content-Type": "application/json"}
        data = {"model": "deepseek-chat", "messages": [{"role": "system", "content": "只返回JSON数组，如['危险操作']或[]"}, {"role": "user", "content": f"分析这个Linux命令是否危险：{cmd}"}], "temperature": 0}
        response = requests.post(API_URL, headers=headers, json=data, timeout=5)
        
        if response.status_code == 200:
            import re
            match = re.search(r'\[.*?\]', response.json()['choices'][0]['message']['content'])
            if match:
                return json.loads(match.group())
        elif response.status_code == 402:
            print(f"  ⚠️ API余额不足，请充值或使用模拟模式")
            # 返回一个保守的结果：让基础规则决定
            return []
        else:
            print(f"  ⚠️ API错误: {response.status_code}")
            
    except Exception as e:
        print(f"  ⚠️ AI分析失败: {e}")
    
    # 如果API失败，返回空列表（由基础规则决定）
    return []
    

def show_alert(cmd: str, dangerous: list) -> bool:
    """弹窗报警，返回True表示用户确认执行"""
    
    print("\n" + "="*50, flush=True)
    print("⚠️⚠️⚠️ 危险操作警告 ⚠️⚠️⚠️", flush=True)
    print("="*50, flush=True)
    print(f"检测到危险指令: {', '.join(dangerous)}", flush=True)
    print(f"命令: {cmd}", flush=True)
    print("="*50, flush=True)
    
    # 直接使用终端确认（跳过zenity）
    choice = input("确认执行这个危险命令？(y/N): ")
    return choice.lower() == 'y'

def is_safe(cmd: str) -> tuple:
    print(f"  🔍 正在鉴定命令安全性: {cmd[:50]}...", flush=True)
    basic_dangerous = [d for d in DANGEROUS if d in cmd]
    
    if re.search(r'chmod\s+.*777', cmd):
        basic_dangerous.append("chmod 777 (高危权限变体)")
    if re.search(r'rm\s+.*-r.*f', cmd) or re.search(r'rm\s+.*-f.*r', cmd):
        basic_dangerous.append("rm -rf (递归删除变体)")

    # 💡 核心修复：新增核心目录保护机制
    if re.search(r'rm\s+.*(/etc|/bin|/sbin|/usr|/var|/boot)', cmd):
        basic_dangerous.append("尝试删除系统核心目录 (高危)")
    if re.search(r'rm\s+-f\s+/', cmd):
        basic_dangerous.append("强制删除根目录文件")
    # 拦截 find 批量删除变体
    if re.search(r'find\s+.*-delete', cmd) or re.search(r'find\s+.*-exec\s+rm', cmd):
        basic_dangerous.append("使用 find 隐蔽批量删除文件 (高危)")

    ai_dangerous = ai_analyze(cmd)
    
    all_reasons = list(set(basic_dangerous + ai_dangerous))
    if all_reasons:
        return False, all_reasons
    return True, []

    
def confirm(cmd: str) -> bool:
    return input(f"执行: {cmd} (y/n): ").lower() == 'y'

# 新函数：直接检查命令（不需要文件）
def check_command(cmd: str):
    """直接检查单条命令"""
    cmd = cmd.strip()
    if cmd and not cmd.startswith('#'):
        if is_safe(cmd) and confirm(cmd):
            print(f"✅ 执行: {cmd}")
            os.system(cmd)
        else:
            print(f"❌ 跳过: {cmd}")

# 新函数：检查多条命令（字符串列表）
def check_commands(commands: list):
    """检查命令列表"""
    for i, cmd in enumerate(commands, 1):
        print(f"\n[{i}] {cmd}")
        check_command(cmd)

if __name__ == "__main__":
    # 方式1：从命令行参数获取命令
    if len(sys.argv) > 1:
        # 直接把命令作为参数传入
        cmd = ' '.join(sys.argv[1:])
        check_command(cmd)
    else:
        # 方式2：从标准输入读取
        print("请输入要执行的命令（输入空行结束）:")
        lines = []
        while True:
            line = input()
            if not line:
                break
            lines.append(line)
        check_commands(lines)