class SoftRobotSimulation {
    constructor() {
        this.canvas = document.getElementById('simulationCanvas');
        this.ctx = this.canvas.getContext('2d');

        this.pressure = 30;
        this.stiffness = 50;

        this.fingerCount = 3;
        this.fingerLength = 150;
        this.fingerWidth = 25;

        this.mechanics = new SoftMechanicsModel({
            fingerLength: this.fingerLength,
            fingerWidth: this.fingerWidth
        });

        this.object = {
            x: 400,
            y: 350,
            width: 80,
            height: 80,
            originalY: 350,
            velocityY: 0,
            isGrabbed: false
        };

        this.animationId = null;
        this.time = 0;

        this.charts = {
            pressureBend: null,
            pressureForce: null
        };

        this.curveData = {
            pressure: [],
            bendAngle: [],
            gripForce: [],
            realTimePressure: [],
            realTimeBend: [],
            realTimeForce: []
        };

        this.isEvaluating = false;
        this.isOptimizing = false;

        this.init();
    }

    init() {
        this.setupEventListeners();
        this.initCharts();
        this.loadCurveData();
        this.animate();
    }

    setupEventListeners() {
        const pressureSlider = document.getElementById('pressureSlider');
        const stiffnessSlider = document.getElementById('stiffnessSlider');
        const objectYSlider = document.getElementById('objectYSlider');

        pressureSlider.addEventListener('input', (e) => {
            this.pressure = parseInt(e.target.value);
            document.getElementById('pressureValue').textContent = `${this.pressure} kPa`;
            this.addRealTimeData();
        });

        stiffnessSlider.addEventListener('input', (e) => {
            this.stiffness = parseInt(e.target.value);
            document.getElementById('stiffnessValue').textContent = `${this.stiffness} MPa`;
            this.loadCurveData();
        });

        objectYSlider.addEventListener('input', (e) => {
            this.object.y = parseInt(e.target.value);
            this.object.originalY = this.object.y;
            document.getElementById('objectYValue').textContent = `${this.object.y} px`;
        });

        document.getElementById('resetBtn').addEventListener('click', () => this.reset());
        document.getElementById('saveBtn').addEventListener('click', () => this.saveState());
        document.getElementById('loadHistoryBtn').addEventListener('click', () => this.loadHistory());
        document.getElementById('clearHistoryBtn').addEventListener('click', () => this.clearHistory());
        document.getElementById('autoEvaluateBtn').addEventListener('click', () => this.autoEvaluate());
        document.getElementById('optimizeBtn').addEventListener('click', () => this.optimizeParameters());
    }

    initCharts() {
        const commonOptions = {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 300 },
            scales: {
                x: {
                    title: { display: true, text: '气压 (kPa)', color: '#94a3b8' },
                    ticks: { color: '#94a3b8' },
                    grid: { color: 'rgba(148, 163, 184, 0.1)' }
                },
                y: {
                    ticks: { color: '#94a3b8' },
                    grid: { color: 'rgba(148, 163, 184, 0.1)' }
                }
            },
            plugins: {
                legend: {
                    labels: { color: '#e2e8f0' }
                }
            }
        };

        const bendCtx = document.getElementById('pressureBendChart').getContext('2d');
        this.charts.pressureBend = new Chart(bendCtx, {
            type: 'line',
            data: {
                labels: [],
                datasets: [
                    {
                        label: '理论曲线',
                        data: [],
                        borderColor: '#7c3aed',
                        backgroundColor: 'rgba(124, 58, 237, 0.1)',
                        borderWidth: 2,
                        fill: true,
                        tension: 0.4,
                        pointRadius: 0
                    },
                    {
                        label: '实时数据',
                        data: [],
                        borderColor: '#22d3ee',
                        backgroundColor: 'transparent',
                        borderWidth: 3,
                        fill: false,
                        tension: 0.1,
                        pointRadius: 4,
                        pointBackgroundColor: '#22d3ee'
                    }
                ]
            },
            options: {
                ...commonOptions,
                scales: {
                    ...commonOptions.scales,
                    y: {
                        ...commonOptions.scales.y,
                        title: { display: true, text: '弯曲角度 (°)', color: '#94a3b8' },
                        min: 0,
                        max: 120
                    }
                }
            }
        });

        const forceCtx = document.getElementById('pressureForceChart').getContext('2d');
        this.charts.pressureForce = new Chart(forceCtx, {
            type: 'line',
            data: {
                labels: [],
                datasets: [
                    {
                        label: '理论曲线',
                        data: [],
                        borderColor: '#f97316',
                        backgroundColor: 'rgba(249, 115, 22, 0.1)',
                        borderWidth: 2,
                        fill: true,
                        tension: 0.4,
                        pointRadius: 0
                    },
                    {
                        label: '实时数据',
                        data: [],
                        borderColor: '#4ade80',
                        backgroundColor: 'transparent',
                        borderWidth: 3,
                        fill: false,
                        tension: 0.1,
                        pointRadius: 4,
                        pointBackgroundColor: '#4ade80'
                    }
                ]
            },
            options: {
                ...commonOptions,
                scales: {
                    ...commonOptions.scales,
                    y: {
                        ...commonOptions.scales.y,
                        title: { display: true, text: '抓取力 (N)', color: '#94a3b8' },
                        min: 0
                    }
                }
            }
        });
    }

    async loadCurveData() {
        try {
            const response = await fetch(`/api/curves?stiffness=${this.stiffness}`);
            const data = await response.json();
            if (data.success) {
                this.curveData.pressure = data.pressure;
                this.curveData.bendAngle = data.bendAngle;
                this.curveData.gripForce = data.gripForce;

                this.charts.pressureBend.data.labels = data.pressure;
                this.charts.pressureBend.data.datasets[0].data = data.bendAngle;
                this.charts.pressureBend.update('none');

                this.charts.pressureForce.data.labels = data.pressure;
                this.charts.pressureForce.data.datasets[0].data = data.gripForce;
                this.charts.pressureForce.update('none');
            }
        } catch (error) {
            console.error('加载曲线数据失败:', error);
        }
    }

    addRealTimeData() {
        this.curveData.realTimePressure.push(this.pressure);
        this.curveData.realTimeBend.push(this.mechanics.state.bendAngle);
        this.curveData.realTimeForce.push(this.mechanics.state.gripForce);

        if (this.curveData.realTimePressure.length > 50) {
            this.curveData.realTimePressure.shift();
            this.curveData.realTimeBend.shift();
            this.curveData.realTimeForce.shift();
        }

        this.updateChartsRealTime();
    }

    updateChartsRealTime() {
        const realTimeBendData = this.curveData.pressure.map((p, i) => {
            const idx = this.curveData.realTimePressure.indexOf(p);
            return idx >= 0 ? this.curveData.realTimeBend[idx] : null;
        });

        const realTimeForceData = this.curveData.pressure.map((p, i) => {
            const idx = this.curveData.realTimePressure.indexOf(p);
            return idx >= 0 ? this.curveData.realTimeForce[idx] : null;
        });

        this.charts.pressureBend.data.datasets[1].data = realTimeBendData;
        this.charts.pressureBend.update('none');

        this.charts.pressureForce.data.datasets[1].data = realTimeForceData;
        this.charts.pressureForce.update('none');
    }

    reset() {
        this.pressure = 30;
        this.stiffness = 50;

        this.mechanics = new SoftMechanicsModel({
            fingerLength: this.fingerLength,
            fingerWidth: this.fingerWidth
        });

        this.object.y = this.object.originalY;
        this.object.velocityY = 0;
        this.object.isGrabbed = false;

        this.curveData.realTimePressure = [];
        this.curveData.realTimeBend = [];
        this.curveData.realTimeForce = [];

        document.getElementById('pressureSlider').value = 30;
        document.getElementById('stiffnessSlider').value = 50;
        document.getElementById('objectYSlider').value = 350;
        document.getElementById('pressureValue').textContent = '30 kPa';
        document.getElementById('stiffnessValue').textContent = '50 MPa';
        document.getElementById('objectYValue').textContent = '350 px';

        this.loadCurveData();
        this.updateStatus('已重置 | Reset');
    }

    calculateContactPenetration() {
        const centerX = this.canvas.width / 2;
        const centerY = 100;

        let maxPenetration = 0;
        let contactCount = 0;

        for (let i = 0; i < this.fingerCount; i++) {
            const baseAngle = (i - (this.fingerCount - 1) / 2) * 30;
            const fingerTip = this.getFingerTipPosition(
                centerX, centerY, baseAngle, this.mechanics.state.bendAngle
            );

            const dx = fingerTip.x - this.object.x;
            const dy = fingerTip.y - this.object.y;
            const distance = Math.sqrt(dx * dx + dy * dy);
            const penetration = this.object.width / 2 + this.fingerWidth - distance;

            if (penetration > 0) {
                contactCount++;
                maxPenetration = Math.max(maxPenetration, penetration);
            }
        }

        return { penetration: maxPenetration, contactCount };
    }

    calculatePhysics() {
        const { penetration, contactCount } = this.calculateContactPenetration();

        const mechanicsState = this.mechanics.update(
            this.pressure,
            this.stiffness,
            penetration,
            this.time
        );

        if (contactCount >= 2 && mechanicsState.bendAngle > 20) {
            this.object.isGrabbed = true;
            const liftHeight = 50 + mechanicsState.gripForce * 2;
            const targetY = this.object.originalY - liftHeight;
            this.object.y += (targetY - this.object.y) * 0.03;
        } else {
            this.object.isGrabbed = false;
            const gravity = 0.3;
            this.object.velocityY += gravity;
            this.object.y += this.object.velocityY;

            if (this.object.y > this.object.originalY) {
                this.object.y = this.object.originalY;
                this.object.velocityY = 0;
            }
        }

        if (this.time % 30 === 0) {
            this.evaluateCurrentState(contactCount);
        }
    }

    async evaluateCurrentState(contactCount) {
        try {
            const response = await fetch('/api/evaluate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    bendAngle: this.mechanics.state.bendAngle,
                    gripForce: this.mechanics.state.gripForce,
                    contactCount,
                    isBuckled: this.mechanics.state.isBuckled,
                    fingerCount: this.fingerCount
                })
            });

            const data = await response.json();
            if (data.success) {
                this.updateEvaluationUI(data.evaluation);
            }
        } catch (error) {
        }
    }

    updateEvaluationUI(evaluation) {
        document.getElementById('gripScore').textContent = evaluation.total;
        document.getElementById('gripGrade').textContent = evaluation.grade;
        document.getElementById('gripProgress').style.width = `${evaluation.total}%`;

        const detailsEl = document.getElementById('evalDetails');
        detailsEl.textContent = evaluation.details;
        detailsEl.className = 'eval-details';

        if (evaluation.success) {
            detailsEl.classList.add('good');
        } else if (evaluation.total >= 40) {
            detailsEl.classList.add('warning');
        } else {
            detailsEl.classList.add('danger');
        }

        const gradeEl = document.getElementById('gripGrade');
        if (evaluation.grade.startsWith('A')) {
            gradeEl.style.color = '#4ade80';
        } else if (evaluation.grade.startsWith('B')) {
            gradeEl.style.color = '#22d3ee';
        } else if (evaluation.grade.startsWith('C')) {
            gradeEl.style.color = '#f59e0b';
        } else {
            gradeEl.style.color = '#ef4444';
        }
    }

    async autoEvaluate() {
        if (this.isEvaluating) return;
        this.isEvaluating = true;

        const btn = document.getElementById('autoEvaluateBtn');
        const originalText = btn.textContent;
        btn.textContent = '评估中...';
        btn.disabled = true;

        this.updateStatus('正在进行自动评估...');

        try {
            const response = await fetch('/api/auto-evaluate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    stiffness: this.stiffness,
                    contactPenetration: 5
                })
            });

            const data = await response.json();
            if (data.success) {
                const best = data.bestResult;
                this.pressure = best.pressure;
                document.getElementById('pressureSlider').value = this.pressure;
                document.getElementById('pressureValue').textContent = `${this.pressure} kPa`;

                this.updateStatus(
                    `评估完成 | 最佳气压: ${best.pressure}kPa, 评分: ${best.evaluation.total}分 (${best.evaluation.grade})`
                );
            }
        } catch (error) {
            this.updateStatus('评估失败');
            console.error('Auto evaluate error:', error);
        } finally {
            this.isEvaluating = false;
            btn.textContent = originalText;
            btn.disabled = false;
        }
    }

    async optimizeParameters() {
        if (this.isOptimizing) return;
        this.isOptimizing = true;

        const btn = document.getElementById('optimizeBtn');
        const originalText = btn.textContent;
        btn.textContent = '优化中...';
        btn.disabled = true;

        this.updateStatus('遗传算法优化参数中...');

        try {
            const targetForce = 15;
            const response = await fetch(
                `/api/optimize?targetForce=${targetForce}&maxIterations=30&populationSize=20`
            );

            const data = await response.json();
            if (data.success) {
                const best = data.bestIndividual;

                this.pressure = best.pressure;
                this.stiffness = best.stiffness;

                document.getElementById('pressureSlider').value = this.pressure;
                document.getElementById('stiffnessSlider').value = this.stiffness;
                document.getElementById('pressureValue').textContent = `${this.pressure} kPa`;
                document.getElementById('stiffnessValue').textContent = `${this.stiffness} MPa`;

                this.loadCurveData();

                this.updateStatus(
                    `优化完成 | 气压: ${best.pressure}kPa, 刚度: ${best.stiffness}MPa, 抓取力: ${best.gripForce}N (适应度: ${best.fitness}%)`
                );
            }
        } catch (error) {
            this.updateStatus('优化失败');
            console.error('Optimization error:', error);
        } finally {
            this.isOptimizing = false;
            btn.textContent = originalText;
            btn.disabled = false;
        }
    }

    getFingerTipPosition(baseX, baseY, baseAngle, bendAngle) {
        const angleRad = (baseAngle + bendAngle) * Math.PI / 180;
        return {
            x: baseX + Math.sin(angleRad) * this.fingerLength,
            y: baseY + Math.cos(angleRad) * this.fingerLength
        };
    }

    draw() {
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

        this.drawBackground();
        this.drawBase();
        this.drawFingers();
        this.drawObject();
        this.drawContactForces();
        this.drawBucklingWarning();
        this.drawInfo();
    }

    drawBackground() {
        const gradient = this.ctx.createLinearGradient(0, 500, 0, 600);
        gradient.addColorStop(0, 'rgba(59, 130, 246, 0.1)');
        gradient.addColorStop(1, 'rgba(59, 130, 246, 0.3)');

        this.ctx.fillStyle = gradient;
        this.ctx.fillRect(0, 500, this.canvas.width, 100);

        this.ctx.strokeStyle = 'rgba(0, 212, 255, 0.1)';
        this.ctx.lineWidth = 1;

        for (let i = 0; i < this.canvas.width; i += 50) {
            this.ctx.beginPath();
            this.ctx.moveTo(i, 0);
            this.ctx.lineTo(i, this.canvas.height);
            this.ctx.stroke();
        }

        for (let i = 0; i < this.canvas.height; i += 50) {
            this.ctx.beginPath();
            this.ctx.moveTo(0, i);
            this.ctx.lineTo(this.canvas.width, i);
            this.ctx.stroke();
        }
    }

    drawBase() {
        const centerX = this.canvas.width / 2;
        const centerY = 100;

        const gradient = this.ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, 60);
        gradient.addColorStop(0, '#475569');
        gradient.addColorStop(1, '#1e293b');

        this.ctx.beginPath();
        this.ctx.arc(centerX, centerY, 50, 0, Math.PI * 2);
        this.ctx.fillStyle = gradient;
        this.ctx.fill();
        this.ctx.strokeStyle = this.mechanics.state.isBuckled ? '#ef4444' : '#00d4ff';
        this.ctx.lineWidth = 2;
        this.ctx.stroke();

        this.ctx.beginPath();
        this.ctx.arc(centerX, centerY, 20, 0, Math.PI * 2);
        this.ctx.fillStyle = '#0f172a';
        this.ctx.fill();
        this.ctx.strokeStyle = '#7c3aed';
        this.ctx.stroke();

        const glowIntensity = this.pressure / 100;
        this.ctx.shadowColor = this.mechanics.state.isBuckled ? '#ef4444' : '#00d4ff';
        this.ctx.shadowBlur = 20 * glowIntensity;
        this.ctx.beginPath();
        this.ctx.arc(centerX, centerY, 10, 0, Math.PI * 2);
        this.ctx.fillStyle = this.mechanics.state.isBuckled
            ? `rgba(239, 68, 68, ${0.3 + glowIntensity * 0.7})`
            : `rgba(0, 212, 255, ${0.3 + glowIntensity * 0.7})`;
        this.ctx.fill();
        this.ctx.shadowBlur = 0;
    }

    drawFingers() {
        const centerX = this.canvas.width / 2;
        const centerY = 100;

        for (let i = 0; i < this.fingerCount; i++) {
            const baseAngle = (i - (this.fingerCount - 1) / 2) * 30;
            this.drawFinger(centerX, centerY, baseAngle, this.mechanics.state.bendAngle, i);
        }
    }

    drawFinger(baseX, baseY, baseAngle, bendAngle, index) {
        const segments = 15;
        const segmentLength = this.fingerLength / segments;

        let currentX = baseX + Math.sin(baseAngle * Math.PI / 180) * 30;
        let currentY = baseY + Math.cos(baseAngle * Math.PI / 180) * 30;
        let currentAngle = baseAngle;

        this.ctx.beginPath();
        this.ctx.moveTo(currentX, currentY);

        const points = [{ x: currentX, y: currentY }];
        const strainColors = [];

        for (let i = 0; i < segments; i++) {
            const progress = (i + 1) / segments;
            const angleIncrease = bendAngle * Math.pow(progress, 1.5);
            currentAngle = baseAngle + angleIncrease;

            const angleRad = currentAngle * Math.PI / 180;
            currentX += Math.sin(angleRad) * segmentLength;
            currentY += Math.cos(angleRad) * segmentLength;

            points.push({ x: currentX, y: currentY });
            this.ctx.lineTo(currentX, currentY);

            const strainAtSegment = this.mechanics.state.greenStrain * progress;
            const hue = 200 - Math.min(60, strainAtSegment * 30);
            strainColors.push(`hsla(${hue}, 70%, ${50 + strainAtSegment * 10}%, 0.9)`);
        }

        for (let i = 0; i < points.length - 1; i++) {
            this.ctx.beginPath();
            this.ctx.moveTo(points[i].x, points[i].y);
            this.ctx.lineTo(points[i + 1].x, points[i + 1].y);
            this.ctx.strokeStyle = this.mechanics.state.isBuckled
                ? `hsla(${Math.sin(this.time * 0.3 + i) * 30}, 80%, 55%, 0.9)`
                : strainColors[i] || `hsla(200, 70%, 60%, 0.9)`;
            this.ctx.lineWidth = this.fingerWidth * (1 - i * 0.03);
            this.ctx.lineCap = 'round';
            this.ctx.stroke();
        }

        const tipX = points[points.length - 1].x;
        const tipY = points[points.length - 1].y;

        this.ctx.beginPath();
        this.ctx.arc(tipX, tipY, 10, 0, Math.PI * 2);
        this.ctx.fillStyle = this.mechanics.state.isContact ? '#ef4444' : '#22d3ee';
        this.ctx.fill();

        if (this.mechanics.state.isContact) {
            this.ctx.shadowColor = '#ef4444';
            this.ctx.shadowBlur = 20;
            this.ctx.fill();
            this.ctx.shadowBlur = 0;
        }

        this.ctx.fillStyle = '#fff';
        this.ctx.font = 'bold 10px Arial';
        this.ctx.textAlign = 'center';
        this.ctx.fillText(`F${index + 1}`, tipX, tipY + 4);
    }

    drawContactForces() {
        if (!this.mechanics.state.isContact) return;

        const centerX = this.canvas.width / 2;
        const centerY = 100;

        for (let i = 0; i < this.fingerCount; i++) {
            const baseAngle = (i - (this.fingerCount - 1) / 2) * 30;
            const fingerTip = this.getFingerTipPosition(
                centerX, centerY, baseAngle, this.mechanics.state.bendAngle
            );

            const dx = this.object.x - fingerTip.x;
            const dy = this.object.y - fingerTip.y;
            const distance = Math.sqrt(dx * dx + dy * dy);

            if (distance < this.object.width / 2 + this.fingerWidth) {
                const forceMagnitude = Math.min(30, this.mechanics.state.contactForce * 2);
                const arrowLength = forceMagnitude * 2;

                const nx = dx / distance;
                const ny = dy / distance;

                const endX = fingerTip.x + nx * arrowLength;
                const endY = fingerTip.y + ny * arrowLength;

                this.ctx.beginPath();
                this.ctx.moveTo(fingerTip.x, fingerTip.y);
                this.ctx.lineTo(endX, endY);
                this.ctx.strokeStyle = 'rgba(239, 68, 68, 0.8)';
                this.ctx.lineWidth = 3;
                this.ctx.stroke();

                const headLength = 10;
                const angle = Math.atan2(ny, nx);
                this.ctx.beginPath();
                this.ctx.moveTo(endX, endY);
                this.ctx.lineTo(
                    endX - headLength * Math.cos(angle - Math.PI / 6),
                    endY - headLength * Math.sin(angle - Math.PI / 6)
                );
                this.ctx.moveTo(endX, endY);
                this.ctx.lineTo(
                    endX - headLength * Math.cos(angle + Math.PI / 6),
                    endY - headLength * Math.sin(angle + Math.PI / 6)
                );
                this.ctx.strokeStyle = 'rgba(239, 68, 68, 0.9)';
                this.ctx.lineWidth = 2;
                this.ctx.stroke();

                this.ctx.fillStyle = 'rgba(239, 68, 68, 0.9)';
                this.ctx.font = 'bold 11px Arial';
                this.ctx.textAlign = 'center';
                this.ctx.fillText(
                    `${(this.mechanics.state.gripForce / this.fingerCount).toFixed(1)}N`,
                    (fingerTip.x + endX) / 2,
                    (fingerTip.y + endY) / 2 - 8
                );
            }
        }
    }

    drawObject() {
        const { x, y, width, height } = this.object;

        this.ctx.save();

        if (this.object.isGrabbed) {
            this.ctx.shadowColor = '#4ade80';
            this.ctx.shadowBlur = 25;
        }

        const gradient = this.ctx.createLinearGradient(x, y - height / 2, x, y + height / 2);
        gradient.addColorStop(0, this.object.isGrabbed ? '#4ade80' : '#f59e0b');
        gradient.addColorStop(1, this.object.isGrabbed ? '#16a34a' : '#d97706');

        this.ctx.fillStyle = gradient;
        this.ctx.fillRect(x - width / 2, y - height / 2, width, height);

        this.ctx.strokeStyle = this.object.isGrabbed ? '#22c55e' : '#fbbf24';
        this.ctx.lineWidth = 3;
        this.ctx.strokeRect(x - width / 2, y - height / 2, width, height);

        this.ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
        this.ctx.fillRect(x - width / 2 + 10, y - height / 2 + 10, width - 20, 10);

        this.ctx.restore();

        this.ctx.fillStyle = '#fff';
        this.ctx.font = 'bold 14px Arial';
        this.ctx.textAlign = 'center';
        this.ctx.fillText('物体', x, y + 5);

        if (this.object.isGrabbed) {
            this.ctx.fillStyle = '#4ade80';
            this.ctx.font = 'bold 12px Arial';
            this.ctx.fillText(
                `抓取力: ${this.mechanics.state.gripForce.toFixed(1)}N`,
                x, y - height / 2 - 12
            );
        }
    }

    drawBucklingWarning() {
        if (!this.mechanics.state.isBuckled) return;

        const alpha = 0.5 + Math.sin(this.time * 0.2) * 0.3;
        this.ctx.fillStyle = `rgba(239, 68, 68, ${alpha * 0.15})`;
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

        this.ctx.fillStyle = `rgba(239, 68, 68, ${alpha})`;
        this.ctx.font = 'bold 18px Arial';
        this.ctx.textAlign = 'center';
        this.ctx.fillText('⚠ 屈曲失稳 | BUCKLING INSTABILITY', this.canvas.width / 2, this.canvas.height - 30);

        const Pcr = this.mechanics.state.criticalPressure;
        this.ctx.fillStyle = 'rgba(239, 68, 68, 0.9)';
        this.ctx.font = 'bold 14px Arial';
        this.ctx.fillText(`P/Pcr = ${(this.pressure / Pcr).toFixed(2)} | 临界压力: ${Pcr.toFixed(1)}kPa`, this.canvas.width / 2, this.canvas.height - 8);
    }

    drawInfo() {
        this.ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        this.ctx.fillRect(10, 10, 200, 140);
        this.ctx.strokeStyle = '#334155';
        this.ctx.lineWidth = 1;
        this.ctx.strokeRect(10, 10, 200, 140);

        this.ctx.fillStyle = '#94a3b8';
        this.ctx.font = '12px Arial';
        this.ctx.textAlign = 'left';
        this.ctx.fillText('仿真时间', 20, 30);
        this.ctx.fillStyle = '#22d3ee';
        this.ctx.font = 'bold 14px Arial';
        this.ctx.fillText((this.time / 60).toFixed(1) + ' s', 20, 48);

        this.ctx.fillStyle = '#94a3b8';
        this.ctx.font = '12px Arial';
        this.ctx.fillText('Green应变', 20, 68);
        this.ctx.fillStyle = '#a78bfa';
        this.ctx.font = 'bold 14px Arial';
        this.ctx.fillText(this.mechanics.state.greenStrain.toFixed(4), 20, 86);

        this.ctx.fillStyle = '#94a3b8';
        this.ctx.font = '12px Arial';
        this.ctx.fillText('Cauchy应力', 20, 106);
        this.ctx.fillStyle = '#f97316';
        this.ctx.font = 'bold 14px Arial';
        this.ctx.fillText(this.mechanics.state.cauchyStress.toFixed(2) + ' MPa', 20, 124);

        const Pcr = this.mechanics.state.criticalPressure;
        const loadRatio = this.pressure / Pcr;
        this.ctx.fillStyle = loadRatio > 1 ? '#ef4444' : '#4ade80';
        this.ctx.font = 'bold 11px Arial';
        this.ctx.fillText(`P/Pcr = ${loadRatio.toFixed(2)}`, 20, 142);

        const barX = this.canvas.width - 160;
        this.ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        this.ctx.fillRect(barX, 10, 150, 150);
        this.ctx.strokeStyle = '#334155';
        this.ctx.strokeRect(barX, 10, 150, 150);

        this.ctx.fillStyle = '#94a3b8';
        this.ctx.font = '12px Arial';
        this.ctx.fillText('气压强度', barX + 10, 30);
        this.ctx.fillStyle = '#1e293b';
        this.ctx.fillRect(barX + 10, 38, 130, 12);
        const pressureGradient = this.ctx.createLinearGradient(barX + 10, 0, barX + 140, 0);
        pressureGradient.addColorStop(0, '#22d3ee');
        pressureGradient.addColorStop(1, '#7c3aed');
        this.ctx.fillStyle = pressureGradient;
        this.ctx.fillRect(barX + 10, 38, this.pressure * 1.3, 12);

        this.ctx.fillStyle = '#94a3b8';
        this.ctx.font = '12px Arial';
        this.ctx.fillText('刚度', barX + 10, 68);
        this.ctx.fillStyle = '#1e293b';
        this.ctx.fillRect(barX + 10, 76, 130, 12);
        this.ctx.fillStyle = '#f59e0b';
        this.ctx.fillRect(barX + 10, 76, this.stiffness * 1.3, 12);

        this.ctx.fillStyle = '#94a3b8';
        this.ctx.font = '12px Arial';
        this.ctx.fillText('弯曲角度', barX + 10, 100);
        this.ctx.fillStyle = '#1e293b';
        this.ctx.fillRect(barX + 10, 108, 130, 12);
        this.ctx.fillStyle = '#a78bfa';
        const angleFill = Math.min(130, this.mechanics.state.bendAngle * 1.3);
        this.ctx.fillRect(barX + 10, 108, angleFill, 12);

        this.ctx.fillStyle = this.mechanics.state.isBuckled ? '#ef4444' : '#4ade80';
        this.ctx.font = 'bold 12px Arial';
        this.ctx.fillText(
            this.mechanics.state.isBuckled ? '⚠ 失稳中' : '✓ 稳定',
            barX + 10, 140
        );
    }

    updateUI() {
        document.getElementById('bendAngle').textContent =
            this.mechanics.state.bendAngle.toFixed(1) + '°';
        document.getElementById('gripForce').textContent =
            this.mechanics.state.gripForce.toFixed(1) + ' N';
        document.getElementById('contactStatus').textContent =
            this.mechanics.state.isContact ? '接触' : '未接触';
        document.getElementById('contactStatus').style.color =
            this.mechanics.state.isContact ? '#ef4444' : '#4ade80';
        document.getElementById('gripStatus').textContent =
            this.mechanics.state.isGripping ? '抓取中' : '未抓取';
        document.getElementById('gripStatus').style.color =
            this.mechanics.state.isGripping ? '#4ade80' : '#94a3b8';
        document.getElementById('bucklingStatus').textContent =
            this.mechanics.state.isBuckled ? '失稳!' : '稳定';
        document.getElementById('bucklingStatus').style.color =
            this.mechanics.state.isBuckled ? '#ef4444' : '#4ade80';
        document.getElementById('stressValue').textContent =
            this.mechanics.state.cauchyStress.toFixed(2) + ' MPa';
        document.getElementById('strainValue').textContent =
            this.mechanics.state.greenStrain.toFixed(4);
        document.getElementById('energyValue').textContent =
            this.mechanics.state.strainEnergy.toFixed(1) + ' mJ';
    }

    updateStatus(text) {
        document.getElementById('statusText').textContent = text;
    }

    buildSnapshotData() {
        return {
            imageData: this.canvas.toDataURL('image/png'),
            mechanics: {
                bendAngle: this.mechanics.state.bendAngle,
                gripForce: this.mechanics.state.gripForce,
                cauchyStress: this.mechanics.state.cauchyStress,
                greenStrain: this.mechanics.state.greenStrain,
                strainEnergy: this.mechanics.state.strainEnergy,
                isBuckled: this.mechanics.state.isBuckled,
                isContact: this.mechanics.state.isContact,
                isGripping: this.mechanics.state.isGripping,
                criticalPressure: this.mechanics.state.criticalPressure,
                tangentModulus: this.mechanics.state.tangentModulus,
                contactDepth: this.mechanics.state.contactDepth,
                lambda: this.mechanics.state.lambda
            },
            parameters: {
                pressure: this.pressure,
                stiffness: this.stiffness
            },
            modelState: this.mechanics.getFullState()
        };
    }

    async saveState() {
        try {
            const snapshot = JSON.stringify(this.buildSnapshotData());

            const response = await fetch('/api/simulate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    pressure: this.pressure,
                    stiffness: this.stiffness,
                    bendAngle: this.mechanics.state.bendAngle,
                    gripForce: this.mechanics.state.gripForce,
                    cauchyStress: this.mechanics.state.cauchyStress,
                    greenStrain: this.mechanics.state.greenStrain,
                    strainEnergy: this.mechanics.state.strainEnergy,
                    tangentModulus: this.mechanics.state.tangentModulus,
                    isBuckled: this.mechanics.state.isBuckled ? 1 : 0,
                    contactDepth: this.mechanics.state.contactDepth,
                    lambda: this.mechanics.state.lambda,
                    criticalPressure: this.mechanics.state.criticalPressure,
                    snapshot
                })
            });

            const result = await response.json();
            if (result.success) {
                this.updateStatus(`已保存 ID: ${result.id} | Saved`);
            }
        } catch (error) {
            this.updateStatus('保存失败 | Save Failed');
            console.error('Save error:', error);
        }
    }

    async loadHistory() {
        try {
            const response = await fetch('/api/history');
            const history = await response.json();

            const historySection = document.getElementById('historySection');
            const historyList = document.getElementById('historyList');

            historySection.style.display = 'block';
            historyList.innerHTML = '';

            if (history.length === 0) {
                historyList.innerHTML = '<p style="color: #94a3b8; text-align: center;">暂无记录</p>';
                return;
            }

            history.forEach(item => {
                const div = document.createElement('div');
                div.className = 'history-item';

                let mechanicsInfo = '';
                try {
                    const snap = JSON.parse(item.snapshot);
                    if (snap.mechanics) {
                        mechanicsInfo = `
                            <span class="param" style="background:rgba(249,115,22,0.2);color:#f97316">σ: ${snap.mechanics.cauchyStress.toFixed(2)}MPa</span>
                            <span class="param" style="background:rgba(167,139,250,0.2);color:#a78bfa">ε: ${snap.mechanics.greenStrain.toFixed(4)}</span>
                            ${snap.mechanics.isBuckled ? '<span class="param" style="background:rgba(239,68,68,0.2);color:#ef4444">失稳</span>' : ''}
                        `;
                    }
                } catch (e) { }

                div.innerHTML = `
                    <div class="time">${new Date(item.timestamp).toLocaleString()}</div>
                    <div class="params">
                        <span class="param">气压: ${item.pressure}kPa</span>
                        <span class="param">刚度: ${item.stiffness}MPa</span>
                        <span class="param">角度: ${item.bend_angle.toFixed(1)}°</span>
                        <span class="param">力: ${item.grip_force.toFixed(1)}N</span>
                        ${mechanicsInfo}
                    </div>
                `;
                div.addEventListener('click', () => this.loadSnapshot(item));
                historyList.appendChild(div);
            });

            this.updateStatus(`已加载 ${history.length} 条记录`);
        } catch (error) {
            this.updateStatus('加载失败 | Load Failed');
            console.error('Load error:', error);
        }
    }

    async loadSnapshot(item) {
        this.pressure = item.pressure;
        this.stiffness = item.stiffness;

        document.getElementById('pressureSlider').value = this.pressure;
        document.getElementById('stiffnessSlider').value = this.stiffness;
        document.getElementById('pressureValue').textContent = `${this.pressure} kPa`;
        document.getElementById('stiffnessValue').textContent = `${this.stiffness} MPa`;

        try {
            const snapResponse = await fetch(`/api/snapshot/${item.id}`);
            const snapData = await snapResponse.json();
            const parsed = JSON.parse(snapData.snapshot);

            if (parsed.modelState) {
                this.mechanics.loadState(parsed.modelState);
                this.updateStatus(
                    `已加载记录 ${item.id} | σ=${parsed.mechanics.cauchyStress.toFixed(2)}MPa`
                );
                return;
            }
        } catch (e) { }

        this.updateStatus(`已加载记录 ${item.id}`);
    }

    async clearHistory() {
        if (confirm('确定要清空所有历史记录吗？')) {
            try {
                await fetch('/api/history', { method: 'DELETE' });
                document.getElementById('historySection').style.display = 'none';
                this.updateStatus('已清空历史记录');
            } catch (error) {
                this.updateStatus('清空失败');
            }
        }
    }

    animate() {
        this.time++;
        this.calculatePhysics();
        this.draw();
        this.updateUI();

        if (this.time % 15 === 0) {
            this.addRealTimeData();
        }

        this.animationId = requestAnimationFrame(() => this.animate());
    }
}

document.addEventListener('DOMContentLoaded', () => {
    new SoftRobotSimulation();
});
