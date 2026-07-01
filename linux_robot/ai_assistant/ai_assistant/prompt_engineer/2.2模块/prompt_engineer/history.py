# /home/liwei/myproject/modules/prompt_engineer/history.py

from typing import List, Dict, Any
import sys

try:
    # 既然根目录已在 sys.path 中，直接从 web_ui 包导入即可
    from web_ui.database import get_recent_history, save_record
    DB_AVAILABLE = True
    print("[系统] 成功连接到 2.5 模块数据库接口")
except ImportError as e:
    DB_AVAILABLE = False
    print(f"[警告] 无法导入数据库模块，将使用内存存储。错误信息: {e}")

class HistoryManager:
    """历史记录管理器 - 通过 2.5 模块与数据库交互"""
    
    def __init__(self):
        self._memory_history = []  # 备用内存存储
    
    def get_recent(self, n: int = 5) -> List[Dict[str, Any]]:
        """获取最近 n 条记录"""
        if DB_AVAILABLE:
            # 从 2.5 模块的数据库读取
            return get_recent_history(n)
        else:
            # 备用：从内存读取
            return self._memory_history[-n:] if self._memory_history else []
    
    def add(self, user_input: str, output: Dict[str, Any]):
        """添加一条记录（通过 2.5 模块保存）"""
        command = output.get("command", "")
        explanation = output.get("explanation", "")
        
        if DB_AVAILABLE:
            # 通过 2.5 模块保存到数据库
            save_record(user_input, command, explanation, success=True)
        else:
            # 备用：保存到内存
            from datetime import datetime
            self._memory_history.append({
                "role": "user",
                "content": user_input,
                "timestamp": datetime.now().isoformat()
            })
            self._memory_history.append({
                "role": "assistant",
                "command": command,
                "explanation": explanation,
                "timestamp": datetime.now().isoformat()
            })
    
    def format_for_ai(self, history: List[Dict[str, Any]]) -> str:
        """格式化成文本供 AI 使用"""
        if not history:
            return "暂无历史记录"
        
        lines = []
        for record in history:
            if record.get("role") == "user":
                lines.append(f"用户: {record['content']}")
            else:
                cmd = record.get("command", "")
                if cmd:
                    lines.append(f"助手(命令): {cmd}")
        return "\n".join(lines)