# /home/liwei/myproject/test_chat.py

from modules.llm_engine import generate_command, show_history, _clear_history

env = {"cwd": "/home/liwei", "os": "Ubuntu"}

print("=" * 60)
print("Linux 命令助手 - 多轮对话测试")
print("架构: AI-1(DeepSeek) → 意图+上下文 | AI-2(SiliconFlow) → 生成回复")
print("=" * 60)
print("\n命令：")
print("  exit    - 退出")
print("  history - 查看历史")
print("  clear   - 清空历史")
print("-" * 60)

while True:
    user_input = input("\n你: ").strip()
    
    if user_input.lower() == "exit":
        print("再见！")
        break
    
    if user_input.lower() == "history":
        show_history()
        continue
    
    if user_input.lower() == "clear":
        _clear_history()
        print("历史已清空")
        continue
    
    if not user_input:
        continue
    
    result = generate_command(user_input, env)
    
    if result.startswith("❓"):
        print(f"\n🤔 {result}")
    elif result.startswith("echo"):
        print(f"\n⚠️ {result}")
    else:
        print(f"\n✅ {result}")

print("\n" + "=" * 60)