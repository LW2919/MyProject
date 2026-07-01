// pages/checkin-calendar/checkin-calendar.js
// 打卡日历页 - 查看打卡历史、统计数据和习惯管理

const WEEKDAY_NAMES = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']

Page({
  /**
   * 页面的初始数据
   */
  data: {
    // 习惯相关
    habitList: [],
    currentHabitId: '',
    currentHabitName: '',
    currentHabitIcon: '',

    // 日历相关
    currentYear: 2026,
    currentMonth: 1,
    calendarGrid: [],
    weekDays: ['日', '一', '二', '三', '四', '五', '六'],

    // 统计数据
    statistics: {
      checkinDays: 0,
      completionRate: 0,
      continuousDays: 0
    },

    // 选中日期相关
    selectedDate: '',
    selectedDateDisplay: '',
    selectedDetail: null,
    selectedDetailLoading: false,

    // 加载状态
    loading: false,

    // 今天日期
    today: ''
  },

  /**
   * 生命周期函数--监听页面加载
   */
  onLoad(options) {
    const now = new Date()
    const year = now.getFullYear()
    const month = now.getMonth() + 1
    const todayStr = this.formatDate(now)

    this.setData({
      currentYear: year,
      currentMonth: month,
      today: todayStr,
      selectedDate: todayStr,
      selectedDateDisplay: this.formatDateDisplay(todayStr)
    })

    this.loadHabitList()
  },

  /**
   * 生命周期函数--监听页面显示
   */
  onShow() {
    // 从其他页面返回时刷新数据
    if (this.data.habitList.length > 0) {
      this.loadCalendarData()
      this.loadSelectedDetail()
    }
  },

  // ==================== 工具函数 ====================

  // 格式化日期为 YYYY-MM-DD
  formatDate(date) {
    const y = date.getFullYear()
    const m = String(date.getMonth() + 1).padStart(2, '0')
    const d = String(date.getDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  },

  // 格式化日期为可读格式（YYYY年M月D日 星期X）
  formatDateDisplay(dateStr) {
    if (!dateStr) return ''
    const parts = dateStr.split('-')
    const date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
    const weekday = WEEKDAY_NAMES[date.getDay()]
    return `${parts[0]}年${Number(parts[1])}月${Number(parts[2])}日 ${weekday}`
  },

  // 获取某月天数
  getDaysInMonth(year, month) {
    return new Date(year, month, 0).getDate()
  },

  // 获取某月第一天是星期几（0=周日，1=周一...）
  getFirstDayOfMonth(year, month) {
    return new Date(year, month - 1, 1).getDay()
  },

  // 判断是否是今天
  isToday(dateStr) {
    return dateStr === this.data.today
  },

  // 判断是否是未来日期
  isFutureDate(dateStr) {
    return dateStr > this.data.today
  },

  // ==================== 日历网格生成 ====================

  // 生成日历网格数据（6行×7列 = 42格）
  generateCalendarGrid(year, month, checkinStatusMap) {
    const daysInMonth = this.getDaysInMonth(year, month)
    const firstDay = this.getFirstDayOfMonth(year, month)
    const prevMonthDays = this.getDaysInMonth(year, month - 1)
    const todayStr = this.data.today
    const selectedDate = this.data.selectedDate

    const grid = []

    // 填充上月末尾日期
    for (let i = firstDay - 1; i >= 0; i--) {
      const day = prevMonthDays - i
      const dateStr = this.formatDate(new Date(year, month - 2, day))
      grid.push({
        date: dateStr,
        day: day,
        isCurrentMonth: false,
        isToday: dateStr === todayStr,
        isSelected: dateStr === selectedDate,
        status: checkinStatusMap[dateStr] || 'none'
      })
    }

    // 填充当月日期
    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = this.formatDate(new Date(year, month - 1, day))
      const status = checkinStatusMap[dateStr] || 'none'
      grid.push({
        date: dateStr,
        day: day,
        isCurrentMonth: true,
        isToday: dateStr === todayStr,
        isSelected: dateStr === selectedDate,
        status: status
      })
    }

    // 填充下月开头日期，补齐 42 格
    const remaining = 42 - grid.length
    for (let day = 1; day <= remaining; day++) {
      const dateStr = this.formatDate(new Date(year, month, day))
      grid.push({
        date: dateStr,
        day: day,
        isCurrentMonth: false,
        isToday: dateStr === todayStr,
        isSelected: dateStr === selectedDate,
        status: checkinStatusMap[dateStr] || 'none'
      })
    }

    return grid
  },

  // ==================== 数据加载 ====================

  // 加载习惯列表
  loadHabitList() {
    this.setData({ loading: true })

    // 调用后端接口获取习惯列表
    // 实际使用时替换为 wx.cloud.callFunction 或 wx.request
    wx.cloud.callFunction({
      name: 'getGroupData',
      data: { groupId: wx.getStorageSync('currentGroupId') || '' }
    }).then(res => {
      if (res.result && res.result.success) {
        // 从小组数据中构建习惯列表
        const group = res.result
        const habits = this.buildHabitListFromGroup(group)

        if (habits.length > 0) {
          this.setData({
            habitList: habits,
            currentHabitId: habits[0].id,
            currentHabitName: habits[0].name,
            currentHabitIcon: habits[0].icon
          }, () => {
            this.loadCalendarData()
            this.loadSelectedDetail()
          })
        } else {
          // 使用默认习惯
          this.setDefaultHabit()
        }
      } else {
        this.setDefaultHabit()
      }
    }).catch(err => {
      console.error('获取习惯列表失败', err)
      // 使用模拟数据（开发阶段）
      this.useMockData()
    }).finally(() => {
      this.setData({ loading: false })
    })
  },

  // 从小组数据构建习惯列表
  buildHabitListFromGroup(group) {
    // 根据小组的打卡类型构建习惯列表
    const checkinType = group.checkinType || 'button'
    const groupName = group.groupName || '我的小组'

    if (checkinType === 'photo') {
      return [
        { id: 'habit_photo', name: '拍照打卡', icon: '📷', color: '#6366f1' }
      ]
    }
    if (checkinType === 'text') {
      return [
        { id: 'habit_text', name: '文字打卡', icon: '✍️', color: '#6366f1' }
      ]
    }

    // 默认按钮打卡 - 以小组为习惯
    return [
      {
        id: group.groupId || 'habit_default',
        name: groupName,
        icon: group.icon || '🌳',
        color: '#6366f1'
      }
    ]
  },

  // 设置默认习惯
  setDefaultHabit() {
    const defaultHabits = [
      { id: 'habit_001', name: '今日打卡', icon: '🌱', color: '#6366f1' }
    ]
    this.setData({
      habitList: defaultHabits,
      currentHabitId: defaultHabits[0].id,
      currentHabitName: defaultHabits[0].name,
      currentHabitIcon: defaultHabits[0].icon
    }, () => {
      this.loadCalendarData()
      this.loadSelectedDetail()
    })
  },

  // 使用模拟数据（开发调试用）
  useMockData() {
    const mockHabits = [
      { id: 'habit_001', name: '晨跑打卡', icon: '🏃', color: '#6366f1' },
      { id: 'habit_002', name: '阅读打卡', icon: '📚', color: '#22c55e' },
      { id: 'habit_003', name: '冥想打卡', icon: '🧘', color: '#f59e0b' },
      { id: 'habit_004', name: '喝水打卡', icon: '💧', color: '#3b82f6' }
    ]

    this.setData({
      habitList: mockHabits,
      currentHabitId: mockHabits[0].id,
      currentHabitName: mockHabits[0].name,
      currentHabitIcon: mockHabits[0].icon
    }, () => {
      this.loadCalendarData()
      this.loadSelectedDetail()
    })
  },

  // 加载日历数据
  loadCalendarData() {
    const { currentYear, currentMonth, currentHabitId } = this.data

    // 调用后端接口获取日历数据
    wx.cloud.callFunction({
      name: 'getGroupStats',
      data: {
        groupId: wx.getStorageSync('currentGroupId') || '',
        habitId: currentHabitId,
        year: currentYear,
        month: currentMonth
      }
    }).then(res => {
      if (res.result && res.result.success) {
        const data = res.result
        const checkinStatusMap = this.buildCheckinStatusMap(data.days || [])
        const grid = this.generateCalendarGrid(currentYear, currentMonth, checkinStatusMap)

        this.setData({
          calendarGrid: grid,
          'statistics.checkinDays': data.checkinDays || data.statistics?.checkinDays || 0,
          'statistics.completionRate': data.completionRate || data.statistics?.completionRate || 0,
          'statistics.continuousDays': data.continuousDays || data.statistics?.continuousDays || 0
        })
      } else {
        // 使用模拟数据
        this.loadMockCalendarData()
      }
    }).catch(err => {
      console.error('获取日历数据失败', err)
      this.loadMockCalendarData()
    })
  },

  // 构建打卡状态映射表
  buildCheckinStatusMap(days) {
    const map = {}
    if (!Array.isArray(days)) return map
    days.forEach(item => {
      const dateStr = item.date
      if (item.status === 'checkin' || item.status === 'miss') {
        map[dateStr] = item.status
      } else if (item.type === 'continuous') {
        map[dateStr] = 'continuous'
      } else if (item.status === 'checkin') {
        map[dateStr] = 'checkin'
      }
    })
    return map
  },

  // 加载模拟日历数据（开发调试用）
  loadMockCalendarData() {
    const { currentYear, currentMonth } = this.data
    const checkinMap = this.getMockCheckinData(currentYear, currentMonth)
    const grid = this.generateCalendarGrid(currentYear, currentMonth, checkinMap)

    // 计算模拟统计数据
    const daysInMonth = this.getDaysInMonth(currentYear, currentMonth)
    let checkinDays = 0
    Object.values(checkinMap).forEach(status => {
      if (status === 'checkin' || status === 'continuous') checkinDays++
    })
    const completionRate = Math.round((checkinDays / daysInMonth) * 100)

    this.setData({
      calendarGrid: grid,
      'statistics.checkinDays': checkinDays,
      'statistics.completionRate': completionRate,
      'statistics.continuousDays': 7
    })
  },

  // 模拟打卡数据（开发调试用）
  getMockCheckinData(year, month) {
    const map = {}
    const daysInMonth = this.getDaysInMonth(year, month)
    const todayStr = this.data.today

    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`

      // 未来日期不标记
      if (dateStr > todayStr) continue

      // 模拟打卡数据：部分日期已打卡，部分缺卡
      const checkinDays = [1, 3, 5, 6, 7, 8, 9, 10, 12, 14, 15, 16]
      const missDays = [2, 4, 11, 13]

      if (checkinDays.includes(day)) {
        // 连续打卡标记（5号到10号为连续）
        map[dateStr] = (day >= 5 && day <= 10) ? 'continuous' : 'checkin'
      } else if (missDays.includes(day)) {
        map[dateStr] = 'miss'
      }
    }
    return map
  },

  // 加载选中日期的打卡详情
  async loadSelectedDetail() {
    const { selectedDate, currentHabitId } = this.data
    this.setData({
      selectedDetailLoading: true,
      selectedDateDisplay: this.formatDateDisplay(selectedDate)
    })

    try {
      const res = await wx.cloud.callFunction({
        name: 'getGroupData',
        data: {
          groupId: wx.getStorageSync('currentGroupId') || '',
          habitId: currentHabitId,
          date: selectedDate
        }
      })

      if (res.result && res.result.success) {
        const detail = this.parseCheckinDetail(res.result, selectedDate)
        // 转换云存储fileID为临时URL
        const imageUrl = await this.resolveImageUrl(detail.imageUrl)
        this.setData({ selectedDetail: { ...detail, imageUrl } })
      } else {
        // 使用模拟数据
        this.loadMockDetail(selectedDate)
      }
    } catch (err) {
      console.error('获取打卡详情失败', err)
      this.loadMockDetail(selectedDate)
    } finally {
      this.setData({ selectedDetailLoading: false })
    }
  },

  // 解析打卡详情数据
  parseCheckinDetail(data, dateStr) {
    if (!data) {
      return { status: 'none', message: '暂无记录' }
    }

    if (data.status === 'miss') {
      return { status: 'miss', message: '当日未打卡' }
    }

    if (data.imageUrl || data.remark || data.checkinTime) {
      return {
        status: data.type === 'continuous' ? 'continuous' : 'checkin',
        imageUrl: data.imageUrl || data.imageFileId || '',
        remark: data.remark || data.content || '',
        checkinTime: data.checkinTime ? data.checkinTime.split(' ')[1] || data.checkinTime : ''
      }
    }

    return { status: 'none', message: '暂无记录' }
  },

  /**
   * 将云存储fileID转换为临时URL
   */
  async resolveCloudImageUrls(fileIds) {
    const cloudIds = [...new Set(fileIds.filter((id) => id && id.startsWith('cloud://')))]
    const urlMap = {}
    if (cloudIds.length === 0) return urlMap

    try {
      const res = await wx.cloud.getTempFileURL({ fileList: cloudIds })
      ;(res.fileList || []).forEach((item) => {
        if (item.fileID && item.tempFileURL) {
          urlMap[item.fileID] = item.tempFileURL
        }
      })
    } catch (err) {
      console.error('获取图片临时链接失败', err)
    }
    return urlMap
  },

  /**
   * 将图片URL转换为可显示的临时URL
   */
  async resolveImageUrl(imageUrl) {
    if (!imageUrl) return ''
    if (!imageUrl.startsWith('cloud://')) return imageUrl  // 已经是http URL或本地路径

    const urlMap = await this.resolveCloudImageUrls([imageUrl])
    const tempUrl = urlMap[imageUrl]
    return (tempUrl && tempUrl.startsWith('http')) ? tempUrl : ''
  },

  // 加载模拟打卡详情（开发调试用）
  loadMockDetail(dateStr) {
    const { currentYear, currentMonth } = this.data
    const checkinMap = this.getMockCheckinData(
      parseInt(dateStr.split('-')[0]),
      parseInt(dateStr.split('-')[1])
    )
    const status = checkinMap[dateStr] || 'none'

    let detail = null
    if (status === 'checkin' || status === 'continuous') {
      detail = {
        status: status,
        imageUrl: '/images/run.jpg',
        remark: '今天完成了3公里，感觉很好！坚持就是胜利。',
        checkinTime: '08:30'
      }
    } else if (status === 'miss') {
      detail = {
        status: 'miss',
        message: '当日未打卡'
      }
    } else {
      detail = {
        status: 'none',
        message: '暂无记录'
      }
    }

    this.setData({ selectedDetail: detail })
  },

  // ==================== 交互事件 ====================

  // 切换习惯
  switchHabit(e) {
    const habitId = e.currentTarget.dataset.id
    if (habitId === this.data.currentHabitId) return

    const habit = this.data.habitList.find(h => h.id === habitId)
    if (!habit) return

    const todayStr = this.data.today

    this.setData({
      currentHabitId: habitId,
      currentHabitName: habit.name,
      currentHabitIcon: habit.icon,
      selectedDate: todayStr,
      selectedDateDisplay: this.formatDateDisplay(todayStr)
    }, () => {
      this.loadCalendarData()
      this.loadSelectedDetail()
    })
  },

  // 切换月份
  changeMonth(e) {
    const delta = parseInt(e.currentTarget.dataset.delta)
    let { currentYear, currentMonth } = this.data

    currentMonth += delta
    if (currentMonth > 12) {
      currentMonth = 1
      currentYear++
    } else if (currentMonth < 1) {
      currentMonth = 12
      currentYear--
    }

    const todayStr = this.data.today

    this.setData({
      currentYear,
      currentMonth,
      selectedDate: todayStr,
      selectedDateDisplay: this.formatDateDisplay(todayStr)
    }, () => {
      this.loadCalendarData()
      this.loadSelectedDetail()
    })
  },

  // 点击日期
  onDateTap(e) {
    const date = e.currentTarget.dataset.date
    const isCurrentMonth = e.currentTarget.dataset.current

    // 非当月日期不可点击
    if (!isCurrentMonth) return

    // 更新选中状态
    const grid = this.data.calendarGrid.map(item => ({
      ...item,
      isSelected: item.date === date
    }))

    this.setData({
      selectedDate: date,
      selectedDateDisplay: this.formatDateDisplay(date),
      calendarGrid: grid
    }, () => {
      this.loadSelectedDetail()
    })
  },

  // 预览打卡图片
  previewImage() {
    const { selectedDetail } = this.data
    if (selectedDetail && selectedDetail.imageUrl) {
      wx.previewImage({
        urls: [selectedDetail.imageUrl],
        current: selectedDetail.imageUrl
      })
    }
  },

  // 返回上一页
  goBack() {
    wx.navigateBack({
      delta: 1,
      fail: () => {
        wx.switchTab({ url: '/pages/index/index' })
      }
    })
  },

  // 跳转到习惯管理
  goToHabitManage() {
    wx.showToast({
      title: '习惯管理页开发中',
      icon: 'none'
    })
    // 开发完成后替换为：
    // wx.navigateTo({ url: '/pages/habit-manage/index' })
  }
})
