// components/checkin-popup/checkin-popup.js
// 打卡弹窗组件逻辑 - 完整交互版

const {
  checkCanCheckin
} = require('../../utils/punishment.js')

/**
 * 上传图片到云存储并获取临时URL
 * @param {string} filePath - 本地临时文件路径
 * @param {string} habitId - 习惯ID（用于生成存储路径）
 * @returns {Promise<{fileID: string, tempUrl: string}>}
 */
async function uploadToCloud(filePath, habitId) {
  const ext = (filePath.match(/\.(\w+)$/) || [, 'jpg'])[1]
  const cloudPath = `checkins/${Date.now()}_${habitId}.${ext}`
  const uploadRes = await wx.cloud.uploadFile({ cloudPath, filePath })
  const fileID = uploadRes.fileID

  // 获取临时URL用于预览
  let tempUrl = ''
  try {
    const urlRes = await wx.cloud.getTempFileURL({ fileList: [fileID] })
    if (urlRes.fileList && urlRes.fileList[0] && urlRes.fileList[0].tempFileURL) {
      tempUrl = urlRes.fileList[0].tempFileURL
    }
  } catch (e) {
    console.error('获取临时URL失败', e)
  }

  return { fileID, tempUrl }
}

function mergeLocalHabit(habit, existing) {
  const cloudFileId = (existing && existing.cloudFileId)
    || habit.cloudFileId
    || (habit.imagePath && String(habit.imagePath).startsWith('cloud://') ? habit.imagePath : null)
    || null
  return {
    ...habit,
    imagePath: existing && existing.imagePath ? existing.imagePath : (habit.imagePath || null),
    cloudFileId,
    textContent: existing ? existing.textContent : (habit.textContent || ''),
    remainingSeconds: existing ? existing.remainingSeconds : (habit.remainingSeconds || (habit.duration ? habit.duration * 60 : 0)),
    isTiming: existing ? existing.isTiming : false,
    checkinTime: existing ? existing.checkinTime : (habit.checkinTime || null)
  }
}

Component({
  /**
   * 组件的属性列表
   */
  properties: {
    // 是否显示弹窗
    show: {
      type: Boolean,
      value: false
    },
    // 小组名称
    groupName: {
      type: String,
      value: ''
    },
    // 习惯列表数据（由父组件传入，不写死）
    habits: {
      type: Array,
      value: []
    },
    userId: { type: String, value: '' }  // 添加
  },

  /**
   * 组件的初始数据
   */
  data: {
    // 是否可提交
    canSubmit: false,
    // 已完成数量
    completedCount: 0,
    // 进度百分比
    progressPercent: 0,
    // 当前倒计时的习惯ID
    activeTimerId: null,
    // 倒计时显示文本
    timerDisplay: '',
    // 内部维护的习惯状态（包含图片路径、剩余秒数等运行时状态）
    localHabits: [],
    // 惩罚拦截相关
    punishBlocked: false,
    punishContent: '',
    punishRemainTime: '',
  },

  /**
   * 数据监听器
   */
  observers: {
    'habits': function(habits) {
      if (!habits || habits.length === 0) return;
      // 初始化本地习惯状态，保留已有的运行时数据
      const localHabits = habits.map(habit => {
        const existing = (this.data.localHabits || []).find(h => h.id === habit.id);
        return mergeLocalHabit(habit, existing);
      });
      this.setData({ localHabits });
      this.updateProgress(localHabits);
    },
    'show': function(show) {
      if (show) {
        // 弹窗打开时初始化
        const habits = this.data.habits || [];
        const localHabits = habits.map(habit => {
          const existing = (this.data.localHabits || []).find(h => h.id === habit.id);
          return mergeLocalHabit(habit, existing);
        });
        this.setData({ localHabits });
        this.updateProgress(localHabits);
      } else {
        // 弹窗关闭时暂停所有倒计时
        this.pauseAllTimers();
      }
    }
  },

  /**
   * 组件生命周期
   */
  lifetimes: {
    attached() {
      // 组件挂载时初始化
      const habits = this.data.habits || [];
      const localHabits = habits.map(habit => mergeLocalHabit(habit, null));
      this.setData({ localHabits });
      this.updateProgress(localHabits);
    },
    detached() {
      // 组件卸载时清理定时器
      this.pauseAllTimers();
    }
  },

  /**
   * 页面生命周期监听（处理切出小程序）
   */
  pageLifetimes: {
    hide() {
      // 页面隐藏时暂停所有倒计时
      this.pauseAllTimers();
    },
    show() {
      // 页面显示时恢复倒计时（如果需要）
      // 这里选择不自动恢复，让用户手动重新开始
    }
  },

  /**
   * 组件的方法列表
   */
  methods: {
    /**
     * 更新进度信息
     */
    updateProgress(localHabits) {
      if (!localHabits || localHabits.length === 0) {
        this.setData({
          completedCount: 0,
          progressPercent: 0,
          canSubmit: false
        });
        return;
      }
      const completedCount = localHabits.filter(h => h.completed).length;
      const progressPercent = (completedCount / localHabits.length) * 100;
      const canSubmit = completedCount === localHabits.length;
      this.setData({
        completedCount,
        progressPercent,
        canSubmit
      });
    },

    /**
     * 点击遮罩层关闭弹窗
     */
    onMaskTap() {
      this.triggerEvent('close');
    },

    /**
     * 点击关闭按钮
     */
    onClose() {
      this.triggerEvent('close');
    },

    /**
     * 类型1 - 拍照打卡
     */
    async onPhotoCheckin(e) {
      const habitId = e.currentTarget.dataset.id;

      wx.showLoading({ title: '上传中...', mask: true })

      wx.chooseImage({
        count: 1,
        sourceType: ['camera', 'album'],
        success: async (res) => {
          try {
            const tempFilePath = res.tempFilePaths[0];
            // 上传图片到云存储并获取临时URL
            const { fileID, tempUrl } = await uploadToCloud(tempFilePath, habitId)

            const now = new Date();
            const timeStr = this.formatDateTime(now);
            // 更新本地习惯状态：使用临时URL预览，fileID用于提交
            const localHabits = this.data.localHabits.map(h => {
              if (h.id === habitId) {
                return {
                  ...h,
                  completed: true,
                  imagePath: tempUrl || fileID,  // 优先用临时URL预览
                  cloudFileId: fileID,            // 保存云存储ID用于提交
                  checkinTime: timeStr,
                  uploadStatus: '已上传，等待审核'
                };
              }
              return h;
            });
            this.setData({ localHabits });
            this.updateProgress(localHabits);
            wx.hideLoading()
            wx.showToast({
              title: '拍照打卡成功',
              icon: 'success',
              duration: 1500
            });
            // 传递云存储ID和临时URL
            this.triggerEvent('habitComplete', { habitId, type: 'photo', imagePath: fileID, tempUrl, checkinTime: timeStr });
          } catch (err) {
            wx.hideLoading()
            console.error('上传图片失败:', err);
            wx.showToast({
              title: '上传失败，请重试',
              icon: 'none',
              duration: 1500
            });
          }
        },
        fail: (err) => {
          wx.hideLoading()
          console.log('选择图片失败:', err);
          wx.showToast({
            title: '取消选择',
            icon: 'none',
            duration: 1500
          });
        }
      });
    },

    /**
     * 类型2 - 上传截图打卡
     */
    async onImageCheckin(e) {
      const habitId = e.currentTarget.dataset.id;

      wx.showLoading({ title: '上传中...', mask: true })

      wx.chooseImage({
        count: 1,
        sourceType: ['album', 'camera'],
        success: async (res) => {
          try {
            const tempFilePath = res.tempFilePaths[0];
            // 上传图片到云存储并获取临时URL
            const { fileID, tempUrl } = await uploadToCloud(tempFilePath, habitId)

            const now = new Date();
            const timeStr = this.formatDateTime(now);
            // 更新本地习惯状态：使用临时URL预览，fileID用于提交
            const localHabits = this.data.localHabits.map(h => {
              if (h.id === habitId) {
                return {
                  ...h,
                  completed: true,
                  imagePath: tempUrl || fileID,  // 优先用临时URL预览
                  cloudFileId: fileID,            // 保存云存储ID用于提交
                  checkinTime: timeStr,
                  uploadStatus: '已上传，等待审核'
                };
              }
              return h;
            });
            this.setData({ localHabits });
            this.updateProgress(localHabits);
            wx.hideLoading()
            wx.showToast({
              title: '截图上传成功',
              icon: 'success',
              duration: 1500
            });
            // 传递云存储ID和临时URL
            this.triggerEvent('habitComplete', { habitId, type: 'image', imagePath: fileID, tempUrl, checkinTime: timeStr });
          } catch (err) {
            wx.hideLoading()
            console.error('上传图片失败:', err);
            wx.showToast({
              title: '上传失败，请重试',
              icon: 'none',
              duration: 1500
            });
          }
        },
        fail: (err) => {
          wx.hideLoading()
          console.log('选择图片失败:', err);
          wx.showToast({
            title: '取消选择',
            icon: 'none',
            duration: 1500
          });
        }
      });
    },

    /**
     * 文字打卡 - 输入内容
     */
    onTextInput(e) {
      const habitId = e.currentTarget.dataset.id;
      const value = e.detail.value;
      const localHabits = this.data.localHabits.map(h => {
        if (h.id === habitId) return { ...h, textContent: value };
        return h;
      });
      this.setData({ localHabits });
    },

    /**
     * 文字打卡 - 提交
     */
    onTextCheckin(e) {
      const habitId = e.currentTarget.dataset.id;
      const habit = this.data.localHabits.find(h => h.id === habitId);
      if (!habit || habit.completed) return;

      const minLen = habit.minLength || 20;
      const content = String(habit.textContent || '').trim();
      if (content.length < minLen) {
        wx.showToast({
          title: `至少 ${minLen} 字`,
          icon: 'none',
          duration: 1500
        });
        return;
      }

      const now = new Date();
      const timeStr = this.formatDateTime(now);
      const localHabits = this.data.localHabits.map(h => {
        if (h.id === habitId) {
          return {
            ...h,
            completed: true,
            textContent: content,
            checkinTime: timeStr,
            uploadStatus: '待审核'
          };
        }
        return h;
      });
      this.setData({ localHabits });
      this.updateProgress(localHabits);
      wx.showToast({
        title: '文字已填写',
        icon: 'success',
        duration: 1500
      });
      this.triggerEvent('habitComplete', { habitId, type: 'text', textContent: content, checkinTime: timeStr });
    },

    /**
     * 类型3 - 倒计时打卡（冥想）
     */
    onTimerCheckin(e) {
      const habitId = e.currentTarget.dataset.id;
      const habit = this.data.localHabits.find(h => h.id === habitId);
      if (!habit || habit.completed) return;
      // 如果已经在倒计时中，不做任何操作
      if (habit.isTiming) {
        wx.showToast({
          title: '冥想进行中...',
          icon: 'none',
          duration: 1500
        });
        return;
      }
      // 开始倒计时
      const remainingSeconds = habit.remainingSeconds || (habit.duration ? habit.duration * 60 : 900);
      const localHabits = this.data.localHabits.map(h => {
        if (h.id === habitId) {
          return { ...h, isTiming: true, remainingSeconds };
        }
        return h;
      });
      this.setData({ localHabits, activeTimerId: habitId });
      this.startTimer(habitId, remainingSeconds);
    },

    /**
     * 启动倒计时器
     */
    startTimer(habitId, seconds) {
      let remaining = seconds;
      // 先更新一次显示
      this.updateTimerDisplay(habitId, remaining);
      // 清除可能存在的旧定时器
      if (this._timerInterval) {
        clearInterval(this._timerInterval);
      }
      this._timerInterval = setInterval(() => {
        remaining--;
        this.updateTimerDisplay(habitId, remaining);
        // 更新本地状态的剩余秒数
        const localHabits = this.data.localHabits.map(h => {
          if (h.id === habitId) {
            return { ...h, remainingSeconds: remaining };
          }
          return h;
        });
        this.setData({ localHabits });
        if (remaining <= 0) {
          // 倒计时结束
          clearInterval(this._timerInterval);
          this._timerInterval = null;
          this.onTimerComplete(habitId);
        }
      }, 1000);
    },

    /**
     * 更新倒计时显示
     */
    updateTimerDisplay(habitId, seconds) {
      const mins = Math.floor(seconds / 60).toString().padStart(2, '0');
      const secs = (seconds % 60).toString().padStart(2, '0');
      const display = `冥想中 ${mins}:${secs}`;
      this.setData({ timerDisplay: display });
    },

    /**
     * 倒计时完成
     */
    onTimerComplete(habitId) {
      const now = new Date();
      const timeStr = this.formatDateTime(now);
      const localHabits = this.data.localHabits.map(h => {
        if (h.id === habitId) {
          return {
            ...h,
            completed: true,
            isTiming: false,
            remainingSeconds: 0,
            checkinTime: timeStr
          };
        }
        return h;
      });
      this.setData({ localHabits, activeTimerId: null, timerDisplay: '' });
      this.updateProgress(localHabits);
      wx.showToast({
        title: '冥想完成！',
        icon: 'success',
        duration: 2000
      });
      this.triggerEvent('habitComplete', { habitId, type: 'timer', checkinTime: timeStr });
    },

    /**
     * 暂停所有倒计时
     */
    pauseAllTimers() {
      if (this._timerInterval) {
        clearInterval(this._timerInterval);
        this._timerInterval = null;
      }
      // 标记所有进行中的倒计时为暂停状态
      const localHabits = this.data.localHabits.map(h => {
        if (h.isTiming) {
          return { ...h, isTiming: false };
        }
        return h;
      });
      this.setData({ localHabits, activeTimerId: null, timerDisplay: '' });
    },

    /**
     * 格式化日期时间
     */
    formatDateTime(date) {
      const year = date.getFullYear();
      const month = (date.getMonth() + 1).toString().padStart(2, '0');
      const day = date.getDate().toString().padStart(2, '0');
      const hours = date.getHours().toString().padStart(2, '0');
      const minutes = date.getMinutes().toString().padStart(2, '0');
      return `${year}-${month}-${day} ${hours}:${minutes}`;
    },

    /**
     * 格式化时间（仅时分）
     */
    formatTime(date) {
      const hours = date.getHours().toString().padStart(2, '0');
      const minutes = date.getMinutes().toString().padStart(2, '0');
      return `${hours}:${minutes}`;
    },

        /**
     * 检查是否有未完成的惩罚
     * @returns {Promise<boolean>} true-可以打卡，false-被拦截
     */
        /**
     * 检查是否有未完成的惩罚
     */
        async checkPunishmentBeforeSubmit() {
          try {
            const userId = this.properties.userId
            if (!userId) return true
            
            const result = await checkCanCheckin(userId)
            if (!result.canCheckin) {
              wx.showModal({
                title: '无法打卡',
                content: `请先完成惩罚：${result.punishContent}\n剩余时间：${result.remainTime}`,
                showCancel: false,
                confirmText: '知道了'
              })
              return false
            }
            return true
          } catch (err) {
            console.error('惩罚检查失败:', err)
            return true
          }
        },

    /**
     * 显示惩罚拦截弹窗
     */
    showPunishBlockModal() {
      const { punishContent, punishRemainTime } = this.data
      wx.showModal({
        title: '⚠️ 无法打卡',
        content: `请先完成惩罚：${punishContent}\n剩余时间：${punishRemainTime}`,
        showCancel: false,
        confirmText: '知道了',
        success: () => {
          this.setData({ punishBlocked: false })
        }
      })
    },
        /**
     * 提交打卡
     */
        async onSubmit() {
          if (!this.data.canSubmit) {
            wx.showToast({
              title: '请先完成所有习惯打卡',
              icon: 'none',
              duration: 1500
            });
            return;
          }

          // 添加惩罚检查
          const canCheckin = await this.checkPunishmentBeforeSubmit()
          if (!canCheckin) return

          // 构建打卡结果：图片使用cloudFileId（云存储ID）
          const checkinResult = this.data.localHabits.map(h => {
            const cloudFileId = h.cloudFileId
              || (String(h.imagePath || '').startsWith('cloud://') ? h.imagePath : null)
            return {
              id: h.id,
              name: h.name,
              type: h.type,
              completed: h.completed,
              checkinTime: h.checkinTime,
              cloudFileId,
              imagePath: cloudFileId || h.imagePath || null
            }
          });
          this.triggerEvent('submit', {
            habits: checkinResult,
            checkinDate: new Date().toISOString(),
            groupName: this.data.groupName
          });
        }
  }
});
