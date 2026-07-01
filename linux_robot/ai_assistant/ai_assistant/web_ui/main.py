# /home/gxh/ai_assistant/web_ui/main.py

import os
import sys
import asyncio
from nicegui import ui,run,app
# ============================================
# 注入全局初始 CSS，解决 WebSocket 连接前的白屏尴尬
# ============================================
ui.add_head_html('''
    <style>
        /* 1. 消除纯白闪烁，瞬间铺上带有漫反射光晕的学术蓝背景 */
        body {
            background-color: #f8fafc;
            background-image: 
                radial-gradient(at 0% 0%, hsla(217, 100%, 76%, 0.15) 0px, transparent 50%),
                radial-gradient(at 100% 100%, hsla(217, 100%, 76%, 0.15) 0px, transparent 50%);
            background-attachment: fixed;
            margin: 0;
            padding: 0;
        }
        
        /* 2. 核心魔法：当 #app 容器还没被 Vue/NiceGUI 接管时，显示一个科技感加载光环 */
        #app:empty::before {
            content: "";
            position: absolute;
            top: calc(50% - 20px);
            left: calc(50% - 20px);
            width: 40px;
            height: 40px;
            border: 3px solid rgba(59, 130, 246, 0.1); /* 浅色底环 */
            border-top-color: #2563eb; /* 悬浮深蓝光晕 */
            border-radius: 50%;
            animation: spin 0.8s cubic-bezier(0.4, 0, 0.2, 1) infinite;
            box-shadow: 0 0 15px rgba(59, 130, 246, 0.3); /* 边缘漫反射 */
        }
        
        @keyframes spin {
            to { transform: rotate(360deg); }
        }
    </style>
''', shared=True)
# 1. 动态设置项目根目录，确保能跨文件夹导入
# 你的目录结构是 ai_assistant/web_ui/main.py，所以退一级就是根目录
project_root = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if project_root not in sys.path:
    sys.path.append(project_root)
# agent 模块位于仓库根目录（上一级），嵌套目录运行时需额外加入路径
repo_root = os.path.abspath(os.path.join(project_root, ".."))
if repo_root not in sys.path:
    sys.path.insert(0, repo_root)

# 2. 导入 2.5 数据库模块
from web_ui.database import save_record, get_recent_history, verify_user, add_user
# 3. 导入2.2 AI 引擎模块
# 由于文件夹名叫 "2.2模块" (以数字开头且包含点号)，Python 无法用常规 from...import 语法解析
# 所以我们直接把这个文件夹的绝对路径加入系统环境变量
llm_engine_dir = os.path.join(project_root, "prompt_engineer", "2.2模块")
if llm_engine_dir not in sys.path:
    sys.path.append(llm_engine_dir)

# 路径加好后，就可以直接裸导 llm_engine 了（Phase 2 起由 agent 模块统一调度，此处不再直接使用）
# from llm_engine import generate_command

# 4. 导入 Agent 编排模块（Phase 2）
from agent import AgentOrchestrator, AgentRequest, ResponseType

# 5. 导入 2.3 安全管理模块（is_safe 已移入 orchestrator，UI 层仅负责确认弹窗）
# try:
#     from security.safety_guard import is_safe
# except ImportError:
#     from safety_guard import is_safe

#6. 导入 2.1 环境感知模块
# 确保根目录在 sys.path 中后导入
from env_context.env_info import get_env_info
#7. 导入 2.4 执行器模块
from executor.linux_executor import run_linux_command, execute_plugin_if_matched

# 终端结果解释模块
from web_ui.translator import analyze_terminal_output


# ============================================
# 2.5 UI 交互逻辑 (引入左右布局与异步防卡死)
# ============================================
class ChatInterface:
    def __init__(self):
        self.user_id = "default_user"
        self.history_container = None
        self.input_field = None
        self.env = get_env_info()
        self.orchestrator = AgentOrchestrator()

    async def _execute_and_display(self, command: str, user_text: str):
        # AI 的气泡统一放在左侧
        with self.history_container:
            with ui.row().classes('w-full justify-start mb-4'):
                with ui.column().classes('w-full max-w-[85%] gap-2'):
                    
                    # 1. 动作提示分流
                    if "xdg-open" in command or "rhythmbox" in command:
                        status_label = ui.label("🎵 正在为您唤起 Ubuntu 桌面应用...").classes('text-sm text-purple-600 font-bold ml-2')
                    else:
                        status_label = ui.label("正在底层系统执行命令...").classes('text-xs text-gray-500 ml-2')
                
                    # 2. 执行底层操作
                    terminal_out = await run_linux_command(command)
                    
                    # 3. 针对性优化展示与错误捕获
                    if "xdg-open" in command or "rhythmbox" in command:
                        status_label.delete()
                        if "cannot open display" in terminal_out.lower() or "not found" in terminal_out.lower():
                            ui.markdown(f"**❌ 桌面应用唤起失败:** 虚拟机缺少图形界面支持。\n```bash\n{terminal_out}\n```").classes('p-3 bg-red-50 text-red-800 rounded-2xl rounded-tl-sm shadow-sm text-sm border border-red-100')
                            analysis_text = f"唤起失败: {terminal_out}"
                        else:
                            ui.markdown("**✅ 桌面应用已在虚拟机内成功拉起，请前往查看。**").classes('p-3 bg-purple-50 text-purple-800 rounded-2xl rounded-tl-sm shadow-sm text-sm border border-purple-100')
                            analysis_text = "已为您成功拉起相应的桌面多媒体应用。"
                    else:
                        # 普通命令：走 AI 翻译流程
                        status_label.set_text("正在由分析执行结果...")
                        analysis_text = await run.io_bound(analyze_terminal_output, command, terminal_out)
                        status_label.delete()
                        
                        # 蓝色的结果分析框
                        ui.markdown(f"**💡 结果分析:** {analysis_text}").classes('p-3 bg-blue-50 text-blue-900 rounded-2xl rounded-tl-sm shadow-sm text-sm border border-blue-100')
                        
                        # 黑色的终端代码框
                        display_out = "\n".join(terminal_out.splitlines()[:10])
                        if len(terminal_out.splitlines()) > 10:
                            display_out += "\n... (输出过长，已折叠)"
                        ui.markdown(f"```bash\n{display_out}\n```").classes('w-full overflow-x-auto text-xs mt-1 rounded-xl shadow-inner')
                    
        # 4. 存入数据库闭环
        save_record(
            user_id=self.user_id,
            user_input=user_text,
            command=command,
            explanation=analysis_text,
            terminal_result=terminal_out,
            success=True
        )

    async def process_input(self):
        if not self.input_field or not self.input_field.value:
            return
        
        user_text = self.input_field.value
        self.input_field.value = ""  # 立即清空输入框
        
        # 1. 渲染用户消息气泡 (右侧)
        with self.history_container:
            with ui.row().classes('w-full justify-end mb-4'):
                ui.markdown(user_text).classes(
                    'p-3 text-sm text-white rounded-2xl rounded-tr-sm max-w-[80%] '
                    'bg-blue-500/85 backdrop-blur-md border border-blue-400/50 shadow-[0_4px_15px_rgba(59,130,246,0.25)]'
                )
        ui.run_javascript('window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });')
        # 2.  VIP 插件快速通道拦截
        is_plugin, plugin_result = await run.io_bound(execute_plugin_if_matched, user_text)
        
        if is_plugin:
            with self.history_container:
                with ui.row().classes('w-full justify-start mb-1'):
                    ui.markdown(f"**⚡ 触发专属插件:** `{user_text}`").classes('p-2 bg-green-50 text-green-900 rounded-2xl rounded-tl-sm shadow-sm max-w-[85%] text-sm border border-green-200')
                with ui.row().classes('w-full justify-start mb-4'):
                    ui.markdown(f"**💡 插件反馈:** {plugin_result}").classes('p-3 bg-blue-50 text-blue-900 rounded-2xl rounded-tl-sm shadow-sm text-sm border border-blue-100')
            
            save_record(user_input=user_text, command=f"Plugin:{user_text}", explanation=plugin_result, user_id=self.user_id)
            return  # 提前结束，不走后续的 LLM 链路

        # 3. 正常渲染 AI 正在思考的加载动画 (居左)
        with self.history_container:
            thinking_row = ui.row().classes('w-full justify-start mb-4 items-center gap-2 ml-2')
            with thinking_row:
                ui.spinner('dots', size='sm', color='gray')
                ui.label("正在解析您的需求...").classes('text-xs text-gray-500')

        # 4. 调用 Agent 编排器（阻塞 LLM 请求仍走 io_bound，避免 UI 假死）
        current_history = get_recent_history(n=5, user_id=self.user_id)
        agent_request = AgentRequest(
            user_input=user_text,
            user_id=self.user_id,
            env=self.env,
            history=current_history,
        )
        agent_response = await run.io_bound(self.orchestrator.run, agent_request)

        # 5. 思考完毕，安全删除加载动画
        thinking_row.delete()

        # --- 根据 AgentResponse.type 渲染 AI 的专属颜色框 (居左) ---
        with self.history_container:
            if agent_response.type == ResponseType.CLARIFICATION:
                clarification_text = f"❓ {agent_response.message}"
                with ui.row().classes('w-full justify-start mb-4'):
                    ui.markdown(f"**助手:** {clarification_text}").classes('p-3 bg-yellow-50 text-yellow-900 rounded-2xl rounded-tl-sm shadow-sm max-w-[85%] text-sm border border-yellow-200')
                save_record(user_input=user_text, explanation=clarification_text, user_id=self.user_id)

            elif agent_response.type in (ResponseType.ERROR, ResponseType.REJECTED):
                with ui.row().classes('w-full justify-start mb-4'):
                    ui.markdown(f"**助手:** {agent_response.message}").classes('p-3 bg-red-50 text-red-900 rounded-2xl rounded-tl-sm shadow-sm max-w-[85%] text-sm border border-red-200')
                save_record(user_input=user_text, explanation=agent_response.message, user_id=self.user_id, success=False)

            elif agent_response.type in (ResponseType.EXPLANATION, ResponseType.ANSWER):
                with ui.row().classes('w-full justify-start mb-4'):
                    ui.markdown(f"**助手:** {agent_response.message}").classes('p-3 bg-blue-50 text-blue-900 rounded-2xl rounded-tl-sm shadow-sm max-w-[85%] text-sm border border-blue-100')
                save_record(user_input=user_text, explanation=agent_response.message, user_id=self.user_id)

            elif agent_response.type == ResponseType.COMMAND_RESULT:
                response = agent_response.command
                is_media_command = "xdg-open" in response or "rhythmbox" in response
                media_keywords = ["听", "音乐", "播放", "视频", "网页", "歌"]
                is_media_request = any(kw in user_text for kw in media_keywords)
                
                # 业务逻辑兜底拦截
                if is_media_command and not self.env.get("has_gui", True):
                    with ui.row().classes('w-full justify-start mb-4'):
                        with ui.column().classes('w-full max-w-[85%] gap-2'):
                            ui.markdown(f"**生成命令:** `{response}`").classes('p-2 bg-green-50 text-green-900 rounded-2xl rounded-tl-sm shadow-sm text-sm border border-green-200')
                            ui.markdown(f"**❌ 环境受限:** 虚拟机未启动图形桌面(无 DISPLAY)。无法打开应用。").classes('p-2 bg-red-50 text-red-800 rounded-lg text-sm border border-red-100')
                    save_record(user_input=user_text, command=response, explanation="环境拦截: 无GUI", user_id=self.user_id, success=False)
                    return
                
                if is_media_request and not is_media_command:
                    if not response.startswith(('ls', 'find', 'cat', 'top', 'ps', 'grep')):
                        with ui.row().classes('w-full justify-start mb-4'):
                            with ui.column().classes('w-full max-w-[85%] gap-2'):
                                ui.markdown(f"**生成命令:** `{response}`").classes('p-2 bg-green-50 text-green-900 rounded-2xl rounded-tl-sm shadow-sm text-sm border border-green-200')
                                ui.markdown(f"**⚠️ 规范拦截:** 不支持该多媒体执行方式，请尝试更明确的指令。").classes('p-2 bg-orange-50 text-orange-800 rounded-lg text-sm border border-orange-100')
                        save_record(user_input=user_text, command=response, explanation="业务拦截: 幻觉多媒体指令", user_id=self.user_id, success=False)
                        return

                with ui.row().classes('w-full justify-start mb-1'):
                    ui.markdown(f"**生成命令:** `{response}`").classes('p-2 bg-green-50 text-green-900 rounded-2xl rounded-tl-sm shadow-sm max-w-[85%] text-sm border border-green-200')
                
                if agent_response.requires_confirmation:
                    danger_reasons = agent_response.danger_reasons or []
                    reason_str = "、".join(danger_reasons)
                    with ui.dialog() as dialog, ui.card().classes('min-w-[320px] p-6 rounded-2xl shadow-xl'):
                        ui.label('⚠️ 极高风险操作确认').classes('text-xl font-bold text-red-600')
                        ui.label(f'检测到危险行为：{reason_str}').classes('text-sm text-gray-600 mb-2')
                        ui.markdown(f'**即将执行：** `{response}`').classes('p-2 bg-red-50 rounded text-red-700 font-mono w-full')
                        ui.label('强制执行此命令可能导致系统损坏或数据丢失，是否继续？').classes('mt-4 text-sm font-medium')
                        
                        with ui.row().classes('w-full justify-end mt-5 gap-3'):
                            ui.button('取消', on_click=lambda: dialog.submit('cancel')).props('outline rounded').classes('px-5 text-gray-600')
                            ui.button('强制执行', color='red-6', on_click=lambda: dialog.submit('confirm')).props('rounded').classes('px-5')
                    
                    user_choice = await dialog
                    
                    if user_choice == 'confirm':
                        await self._execute_and_display(response, user_text)
                    else:
                        with ui.row().classes('w-full justify-start mb-4'):
                            ui.markdown("🛡️ 安全防护：已取消本次危险操作。").classes('p-3 bg-orange-50 text-orange-800 rounded-2xl rounded-tl-sm shadow-sm max-w-[85%] text-sm border border-orange-100')
                        save_record(user_input=user_text, command=response, explanation=f"用户取消({reason_str})", user_id=self.user_id, success=False)
                else:
                    await self._execute_and_display(response, user_text)
        ui.run_javascript('window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });')
# --- 登录页面，区分用户需求绑定数据库 ---
@ui.page('/login')
def login_page():
    def try_login():
        if verify_user(username.value, password.value):
            app.storage.user['authenticated'] = True
            app.storage.user['username'] = username.value
            ui.navigate.to('/')
        else:
            ui.notify('用户名或密码错误', color='negative')

    with ui.card().classes('absolute-center p-8 shadow-2xl').style('width: 350px; backdrop-filter: blur(10px); background: rgba(255,255,255,0.8); border: 1px solid #e2e8f0;'):
        ui.label('NL-Shell 系统登录').classes('text-2xl font-bold text-slate-800 mb-4 mx-auto')
        username = ui.input('用户名').classes('w-full')
        password = ui.input('密码', password=True).classes('w-full').on('keydown.enter', try_login)
        
        with ui.row().classes('w-full mt-4'):
            ui.button('进入系统', on_click=try_login).classes('flex-grow bg-blue-600 text-white rounded-lg')
            # 跳转到注册页的按钮
            ui.button('注册账号', on_click=lambda: ui.navigate.to('/register')).props('outline').classes('flex-grow rounded-lg')

# --- 注册页面 ---
@ui.page('/register')
def register_page():
    def try_register():
        if not new_username.value or not new_password.value:
            ui.notify('用户名或密码不能为空', color='warning')
            return
        
        # 调用 database.py 里的 add_user 函数
        # 注意：add_user 内部处理了重复注册的情况 
        add_user(new_username.value, new_password.value)
        ui.notify('注册成功！请登录', color='positive')
        ui.navigate.to('/login')

    with ui.card().classes('absolute-center p-8 shadow-2xl').style('width: 350px; backdrop-filter: blur(10px); background: rgba(255,255,255,0.8); border: 1px solid #e2e8f0;'):
        ui.label('新用户注册').classes('text-2xl font-bold text-slate-800 mb-4 mx-auto')
        new_username = ui.input('设置用户名').classes('w-full')
        new_password = ui.input('设置密码', password=True).classes('w-full')
        
        with ui.row().classes('w-full mt-4'):
            ui.button('确定注册', on_click=try_register).classes('flex-grow bg-green-600 text-white rounded-lg')
            ui.button('返回登录', on_click=lambda: ui.navigate.to('/login')).props('flat').classes('flex-grow')

# ============================================
# 主页面布局
# ============================================
@ui.page('/')
def main_page():
    # 1. 判断如果没有登录，就踢回登录页
    if not app.storage.user.get('authenticated', False):
        return ui.navigate.to('/login')

    # 2. 获取当前用户，并传给 chat
    current_user = app.storage.user.get('username')
    chat = ChatInterface()
    chat.user_id = current_user  # 绑定当前用户

    # --- 左侧抽屉栏 (清透磨砂玻璃质感 + 折叠面板结构) ---
    with ui.left_drawer(value=True).classes('bg-white/80 backdrop-blur-md border-r border-blue-50 shadow-[2px_0_15px_rgba(59,130,246,0.05)] p-0') as drawer:
        with ui.column().classes('w-full p-4 border-b border-slate-100'):
            ui.label('NL-Shell 使用手册').classes('text-base font-bold text-slate-800 tracking-wide')
            ui.label('打破命令行门槛，实现所言即所得').classes('text-xs text-slate-500 mt-1')
        
        # 使用滚动区域和折叠面板，保持 B 端界面的干净整洁
        with ui.scroll_area().classes('w-full h-full p-2'):
            # 1. 账号与环境
            with ui.expansion('1. 账号与环境准备', icon='dns').classes('w-full text-sm font-medium text-slate-700'):
                ui.markdown('- **多用户隔离**: 独立对话与文件上下文，保障数据安全。\n- **环境感知**: 自动探测 OS、当前目录(CWD)及图形界面(GUI)。').classes('text-xs text-slate-600 mt-1 leading-relaxed')
            
            # 2. 颜色状态看板 (还原真实颜色标签)
            with ui.expansion('2. 多模态状态看板', icon='palette').classes('w-full text-sm font-medium text-slate-700'):
                with ui.column().classes('gap-2 mt-2 w-full text-xs font-mono'):
                    ui.label('🟢 绿色：成功生成指令').classes('p-1.5 px-3 bg-green-50 text-green-700 border border-green-100 rounded-md w-full shadow-sm')
                    ui.label('🟡 黄色：意图澄清/引导').classes('p-1.5 px-3 bg-yellow-50 text-yellow-700 border border-yellow-100 rounded-md w-full shadow-sm')
                    ui.label('🔵 蓝色：结果深度分析').classes('p-1.5 px-3 bg-blue-50 text-blue-700 border border-blue-100 rounded-md w-full shadow-sm')
                    ui.label('🔴 红色：系统报错/拦截').classes('p-1.5 px-3 bg-red-50 text-red-700 border border-red-100 rounded-md w-full shadow-sm')
                    ui.label('⚪ 白色：终端原始输出').classes('p-1.5 px-3 bg-white/90 text-slate-700 border border-slate-200 rounded-md w-full shadow-sm')
            # 3. 多媒体穿透
            with ui.expansion('3. GUI 穿透体验', icon='widgets').classes('w-full text-sm font-medium text-slate-700'):
                ui.markdown('直接唤起虚拟机内部应用,回到虚拟机使用：\n\n示例：\n\n- 🎵 影音: "我想听首放松的轻音乐"\n\n- 💻 编程: "为我写个斐波那契数列的C++代码存桌面"\n\n- 🌐 网页: "搜索 Linux 实验资料"').classes('text-xs text-slate-600 mt-1 leading-relaxed')
            # 4. 上下文记忆
            with ui.expansion('4. 智能上下文记忆', icon='history').classes('w-full text-sm font-medium text-slate-700'):
                ui.markdown('支持口语化指代识别：\n1. "在桌面建文件夹 test"\n2. "把**它**重命名为 demo"\n3. "把**它**删了吧"').classes('text-xs text-slate-600 mt-1 leading-relaxed')

            # 5. 安全屏障
            with ui.expansion('5. Safety Guard', icon='gpp_good').classes('w-full text-sm font-medium text-slate-700'):
                ui.markdown('**正则+AI 双重鉴定**:\n精准拦截 `rm -rf` 等高危操作。触发拦截后，必须通过强制确认弹窗手动授权，指令才会下发到底层。').classes('text-xs text-slate-600 mt-1 leading-relaxed')

            # 底部小贴士区域
            with ui.column().classes('mt-6 mx-2 p-3 bg-blue-50/50 rounded-xl border border-blue-100/50'):
                ui.label('💡 小贴士').classes('font-bold text-blue-800 text-xs mb-1')
                ui.markdown('- 环境受限: 请检查虚拟机是否开启桌面环境。\n- 网络卡顿: 可在 `config.py` 中调大 TIMEOUT 数值。').classes('text-[11px] text-blue-600/80 leading-tight')
                ui.markdown('- 环境受限: 请检查虚拟机是否开启桌面环境。\n- 网络卡顿: 可在 `config.py` 中调大 TIMEOUT 数值。').classes('text-[11px] text-blue-600/80 leading-tight')


    # --- 顶部的 header，加上控制侧边栏的菜单按钮 ---
    with ui.header().classes('bg-slate-800 items-center justify-between px-4 shadow-md'):
        with ui.row().classes('items-center gap-3'):
            # 汉堡菜单按钮，点击切换抽屉的显隐
            ui.button(icon='menu', on_click=lambda: drawer.toggle()).props('flat color=white round dense')
            ui.label('NL-Shell: 基于大语言模型的系统级智能交互平台').classes('font-bold text-xl tracking-wide')
            
        with ui.row().classes('items-center'):
            ui.label(f'欢迎，{current_user}').classes('text-sm text-slate-300 mr-4')
            ui.button('退出', on_click=lambda: (app.storage.user.clear(), ui.navigate.to('/login'))).props('flat color=white size=sm outline rounded')

    chat.history_container = ui.column().classes('w-full max-w-3xl mx-auto p-4 mb-24')
    
    # 4. 拉取历史记录并根据不同状态还原气泡 UI
    try:
        # 这里建议把 n 调大一点，比如加载 10 条历史，体验更好
        existing_history = get_recent_history(n=20, user_id=current_user)
        with chat.history_container:
            for item in existing_history:
                role = item.get('role')
                
                # --- 用户气泡：右对齐，清透学术蓝玻璃拟态 ---
                if role == 'user':
                    with ui.row().classes('w-full justify-end mb-4'):
                        ui.markdown(item.get('content', '')).classes(
                            'p-3 text-sm text-white rounded-2xl rounded-tr-sm max-w-[80%] '
                            'bg-blue-500/85 backdrop-blur-md border border-blue-400/50 shadow-[0_4px_15px_rgba(59,130,246,0.25)]'
                        )
                # --- 助手气泡：左对齐，根据字段细分状态 ---
                else:
                    cmd = item.get('command') or ""
                    exp = item.get('explanation') or ""
                    content_text = item.get('content') or ""

                    # 场景 1：无命令的纯反问 (黄色)
                    if not cmd and exp.startswith("❓"):
                        with ui.row().classes('w-full justify-start mb-4'):
                            ui.markdown(f"**助手:** {exp}").classes('p-3 bg-yellow-50 text-yellow-900 rounded-2xl rounded-tl-sm shadow-sm max-w-[85%] text-sm border border-yellow-200')
                    
                    # 场景 2：无命令的报错 (红色)
                    elif not cmd and (exp.startswith("echo") or "抱歉" in exp):
                        with ui.row().classes('w-full justify-start mb-4'):
                            ui.markdown(f"**助手:** {exp}").classes('p-3 bg-red-50 text-red-900 rounded-2xl rounded-tl-sm shadow-sm max-w-[85%] text-sm border border-red-200')
                    
                    # 场景 3：包含具体命令的执行 (绿色命令 + 下方状态)
                    elif cmd:
                        # 渲染绿色的命令框
                        with ui.row().classes('w-full justify-start mb-1'):
                            ui.markdown(f"**生成命令:** `{cmd}`").classes('p-2 bg-green-50 text-green-900 rounded-2xl rounded-tl-sm shadow-sm max-w-[85%] text-sm border border-green-200')
                        
                        # 渲染命令下方的分析结果或拦截提示
                        with ui.row().classes('w-full justify-start mb-4'):
                            with ui.column().classes('w-full max-w-[85%] gap-2'):
                                if "拦截" in exp or "取消" in exp:
                                    # 环境或安全拦截 (橙色/红色)
                                    ui.markdown(f"**🛡️ 状态:** {exp}").classes('p-2 bg-orange-50 text-orange-800 rounded-lg text-sm border border-orange-100')
                                elif exp:
                                    # 正常执行的蓝框分析
                                    ui.markdown(f"**💡 结果分析:** {exp}").classes('p-3 bg-blue-50 text-blue-900 rounded-2xl rounded-tl-sm shadow-sm text-sm border border-blue-100')
                                    # 从 content 中切片还原终端黑色代码框
                                    if "[终端反馈]:" in content_text:
                                        terminal_part = content_text.split("[终端反馈]:")[1].strip()
                                        ui.markdown(f"```bash\n{terminal_part}\n```").classes('w-full overflow-x-auto text-xs mt-1 rounded-xl shadow-inner')

    except Exception as e:
        print(f"历史记录加载失败: {e}")

    # 底部的输入框逻辑不用动，保持原样
    with ui.footer().classes('bg-white border-t p-4'):
        with ui.row().classes('w-full max-w-3xl mx-auto items-center'):
            chat.input_field = ui.input(placeholder='请输入您的需求...').classes('flex-grow')\
                .on('keydown.enter', chat.process_input)
            ui.button(icon='send', on_click=chat.process_input)

    ui.timer(0.1, lambda: ui.run_javascript('window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });'), once=True)
# 比如我们选用蓝色的科技晶体 💠
ui.run(
    title='Linux ai-Assistant', 
    port=8080, 
    reload=False, 
    storage_secret='dhu_cs_linux_secret_key_2026',
    favicon='💠'  
)