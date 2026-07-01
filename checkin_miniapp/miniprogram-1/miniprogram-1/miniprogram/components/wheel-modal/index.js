// components/wheel-modal/index.js
// 兼容两种数据格式：
//   1. 字符串数组：['任务1', '任务2', ...]       ← getMyGroups / 云端 adventureList 实际返回格式
//   2. 对象数组：  [{name: '任务1', color: '...'}] ← 组件原设计格式

Component({
  properties: {
    visible: { type: Boolean, value: false },
    missDate: { type: String, value: '' },
    habitName: { type: String, value: '' },
    habitId: { type: String, value: '' },
    groupId: { type: String, value: '' },
    userId: { type: String, value: '' },
    adventureList: {
      type: Array,
      value: []
    }
  },

  data: {
    isSpinning: false,
    hasSpun: false,
    resultVisible: false,
    punishResult: '',
    segments: 0,
    canvasWidth: 280,
    canvasHeight: 280,
    ctx: null,
    currentAngle: 0,
    // 归一化后的任务列表（外部传入 adventureList 后统一转换）
    normalizedTasks: [],
    colorPool: [
      '#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4',
      '#FFEAA7', '#DFE6E9', '#B2F0E5', '#FFB347',
      '#DDA0DD', '#98D8C8', '#F7B787', '#A8E6CF'
    ],
    isEmpty: false  // 任务库为空的标记
  },

  observers: {
    'visible, adventureList': function(visible, list) {
      // 将外部传入数据（字符串数组 / 对象数组）统一归一化成对象数组
      const normalized = this._normalize(list);
      const isEmpty = !normalized || normalized.length === 0;

      if (visible && !isEmpty) {
        this.setData({
          isSpinning: false,
          hasSpun: false,
          resultVisible: false,
          punishResult: '',
          currentAngle: 0,
          segments: normalized.length,
          normalizedTasks: normalized,
          isEmpty: false
        });
        // 延迟绘制，确保 canvas 已挂载
        setTimeout(() => { this.drawWheel(); }, 100);
      } else if (visible && isEmpty) {
        // 任务库为空时不绘制 canvas，直接展示友好提示
        this.setData({
          isSpinning: false,
          hasSpun: false,
          resultVisible: false,
          punishResult: '',
          segments: 0,
          normalizedTasks: [],
          isEmpty: true
        });
      }
    }
  },

  methods: {
    /**
     * 将 adventureList 归一化：统一返回 [{name: string, color: string}]
     * 同时过滤空值、去空白、去重
     */
    _normalize(list) {
      if (!Array.isArray(list) || list.length === 0) return [];

      const pool = this.data.colorPool;
      const seen = new Set();
      const result = [];

      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        let name = '';
        if (typeof item === 'string') {
          name = item.trim();
        } else if (item && typeof item === 'object') {
          name = (item.name || item.content || '').toString().trim();
        }
        if (!name || seen.has(name)) continue;
        seen.add(name);
        result.push({
          name: name,
          color: (item && item.color) || pool[result.length % pool.length]
        });
      }
      return result;
    },

    preventMove() { return false; },

    async drawWheel() {
      try {
        const tasks = this.data.normalizedTasks;
        if (!tasks || tasks.length === 0) {
          this.setData({ isEmpty: true });
          return;
        }
        const query = this.createSelectorQuery();
        query.select('#wheelCanvas')
          .fields({ node: true, size: true })
          .exec((res) => {
            if (!res[0] || !res[0].node) return;
            const canvas = res[0].node;
            const ctx = canvas.getContext('2d');
            const dpr = wx.getSystemInfoSync().pixelRatio;
            canvas.width = this.data.canvasWidth * dpr;
            canvas.height = this.data.canvasHeight * dpr;
            ctx.scale(dpr, dpr);
            this.ctx = ctx;
            this.drawWheelContent();
          });
      } catch (err) {
        console.error('[wheel-modal] 绘制轮盘失败:', err);
      }
    },

    drawWheelContent(rotateAngle = 0) {
      const tasks = this.data.normalizedTasks;
      const segments = tasks && tasks.length;
      if (!this.ctx || !segments || segments === 0) return;

      const ctx = this.ctx;
      const { canvasWidth, canvasHeight, colorPool } = this.data;
      const centerX = canvasWidth / 2;
      const centerY = canvasHeight / 2;
      const radius = canvasWidth / 2 - 2;

      ctx.clearRect(0, 0, canvasWidth, canvasHeight);
      const angleStep = (Math.PI * 2) / segments;

      for (let i = 0; i < segments; i++) {
        const startAngle = i * angleStep + rotateAngle;
        const endAngle = (i + 1) * angleStep + rotateAngle;

        // 扇形填充
        ctx.beginPath();
        ctx.moveTo(centerX, centerY);
        ctx.arc(centerX, centerY, radius, startAngle, endAngle);
        ctx.fillStyle = tasks[i].color || colorPool[i % colorPool.length];
        ctx.fill();

        // 白色描边
        ctx.beginPath();
        ctx.moveTo(centerX, centerY);
        ctx.arc(centerX, centerY, radius, startAngle, endAngle);
        ctx.strokeStyle = 'white';
        ctx.lineWidth = 2;
        ctx.stroke();

        // 文字（防崩溃：确保 name 存在）
        ctx.save();
        ctx.translate(centerX, centerY);
        ctx.rotate(startAngle + angleStep / 2);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = 'bold 11px "PingFang SC"';
        ctx.fillStyle = '#333';

        const textRadius = radius * 0.65;
        let text = (tasks[i].name || '未知任务').toString();
        if (text.length > 10) {
          text = text.slice(0, 9) + '…';
        } else if (text.length > 7) {
          text = text.slice(0, 6) + '…';
        }
        ctx.fillText(text, textRadius, 0);
        ctx.restore();
      }

      // 中心圆
      ctx.beginPath();
      ctx.arc(centerX, centerY, 30, 0, Math.PI * 2);
      ctx.fillStyle = 'white';
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.font = 'bold 14px "PingFang SC"';
      ctx.fillStyle = '#6366f1';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('惩罚', centerX, centerY);
    },

    async onSpin() {
      const tasks = this.data.normalizedTasks;
      if (this.data.isSpinning) return;
      if (!tasks || tasks.length === 0) {
        wx.showToast({ title: '暂无惩罚项，请先添加任务', icon: 'none' });
        return;
      }
      this.setData({ isSpinning: true });

      const segments = tasks.length;
      const rounds = 5 + Math.random() * 5;
      const finalSegment = Math.floor(Math.random() * segments);
      const finalAngle = (Math.PI * 2) - (finalSegment * (Math.PI * 2 / segments));
      const totalAngle = rounds * Math.PI * 2 + finalAngle;
      const startAngle = this.data.currentAngle;
      const duration = 2000;
      const startTime = Date.now();

      const step = () => {
        const now = Date.now();
        const elapsed = now - startTime;
        const progress = Math.min(1, elapsed / duration);
        const easeProgress = 1 - Math.pow(1 - progress, 3);
        const currentAngle = startAngle + totalAngle * easeProgress;

        this.drawWheelContent(currentAngle);

        if (progress < 1) {
          setTimeout(step, 16);
        } else {
          const selectedPunish = tasks[finalSegment % segments];
          this.setData({
            isSpinning: false,
            hasSpun: true,
            resultVisible: true,
            punishResult: selectedPunish.name
          });
          this.triggerEvent('complete', {
            selectedPunish: selectedPunish,
            missDate: this.data.missDate,
            habitId: this.data.habitId,
            groupId: this.data.groupId
          });
        }
      };

      step();
    },

    onConfirm() {
      if (!this.data.hasSpun) return;
      this.triggerEvent('close');
      this.setData({
        resultVisible: false,
        hasSpun: false,
        isSpinning: false
      });
    },

    onCloseEmpty() {
      // 任务库为空时的手动关闭
      this.triggerEvent('close');
    }
  }
});
