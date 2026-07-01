"""实现数据持久化存储，提供初始化数据库、存入记录、以及按照2.2队友要求的格式读取记录的功能。"""

# /home/gxh/ai_assistant/modules/web_ui/database.py

import sqlite3
import os
from datetime import datetime
from typing import List, Dict, Any

# 定义数据库文件存放路径（存放在 web_ui 目录下）
DB_PATH = os.path.join(os.path.dirname(__file__), "chat_history.db")

def init_db():
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    
    # 1. 新增用户表 [cite: 44]
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS users (
            username TEXT PRIMARY KEY,
            password TEXT NOT NULL
        )
    ''')

    # 2. 现有的交互记录表保持不变，但要确保逻辑上外键关联 username 
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS chat_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id TEXT NOT NULL,
            user_input TEXT NOT NULL,
            command TEXT,
            explanation TEXT,
            terminal_result TEXT,
            success BOOLEAN,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    conn.commit()
    conn.close()

# 校验登录函数
def verify_user(username, password):
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute('SELECT * FROM users WHERE username = ? AND password = ?', (username, password))
    user = cursor.fetchone()
    conn.close()
    return user is not None

# 注册用户函数（初始化用）
def add_user(username, password):
    try:
        conn = sqlite3.connect(DB_PATH)
        cursor = conn.cursor()
        cursor.execute('INSERT INTO users (username, password) VALUES (?, ?)', (username, password))
        conn.commit()
        conn.close()
    except sqlite3.IntegrityError:
        pass
def save_record(user_input: str, command: str = "", explanation: str = "", terminal_result: str = "", user_id: str = "default_user", success: bool = True):
    """
    保存一轮完整的对话记录。
    这里包含了从 2.2 拿到的 command/explanation，以及从 2.4 拿到的 terminal_result。
    """
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    
    cursor.execute('''
        INSERT INTO chat_history (user_id, user_input, command, explanation, terminal_result, success, timestamp)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    ''', (user_id, user_input, command, explanation, terminal_result, success, datetime.now().isoformat()))
    
    conn.commit()
    conn.close()

def get_recent_history(n: int = 5, user_id: str = "default_user") -> List[Dict[str, Any]]:
    """
    获取最近 n 轮历史记录，并将其格式化为你队友的 prompt_engineer 模块所期望的字典列表格式。
    """
    if not os.path.exists(DB_PATH):
        return []
        
    conn = sqlite3.connect(DB_PATH)
    # 将游标返回的数据转化为字典格式
    conn.row_factory = sqlite3.Row 
    cursor = conn.cursor()
    
    # 按照时间倒序获取最近 n 条，然后再正序排列以保证时间连贯性
    cursor.execute('''
        SELECT * FROM (
            SELECT * FROM chat_history 
            WHERE user_id = ? 
            ORDER BY timestamp DESC 
            LIMIT ?
        ) ORDER BY timestamp ASC
    ''', (user_id, n))
    
    rows = cursor.fetchall()
    conn.close()
    
    # 将数据库的一行(Row)拆分成 prompt_engineer 习惯的 "user" 和 "assistant" 两条记录
    formatted_history = []
    for row in rows:
        formatted_history.append({
            "role": "user",
            "content": row["user_input"],
            "timestamp": row["timestamp"]
        })
        
        # 在格式化助手返回的内容时，明确标出它当时操作的命令
        assistant_content = f"助手执行了命令: {row['command']}"
        if row["terminal_result"]:
            assistant_content += f"\n[终端反馈]: {row['terminal_result'][:200]}"
            
        formatted_history.append({
            "role": "assistant",
            "content": assistant_content, # 让 AI 清楚看到它上一轮到底在哪个路径下折腾
            "command": row["command"],
            "explanation": row["explanation"]
        })
        
    return formatted_history

# 模块被导入时自动确保数据库及表结构存在
init_db()