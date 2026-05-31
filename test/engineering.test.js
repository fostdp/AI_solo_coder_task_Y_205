const http = require('http');

function assert(condition, testName, detail = '') {
    const results = global.testResults || [];
    if (condition) {
        console.log(`  [${results.length + 1}] ✅ PASS  ${testName}${detail ? '  ' + detail : ''}`);
        results.push({ pass: true, name: testName });
    } else {
        console.log(`  [${results.length + 1}] ❌ FAIL  ${testName}${detail ? '  ' + detail : ''}`);
        results.push({ pass: false, name: testName, detail });
        global.testFailures = global.testFailures || [];
        global.testFailures.push({ name: testName, detail });
    }
    global.testResults = results;
}

function makeRequest(options, postData = null) {
    return new Promise((resolve, reject) => {
        const req = http.request(options, (res) => {
            let data = '';
            res.on('data', (chunk) => { data += chunk; });
            res.on('end', () => {
                try {
                    resolve({ statusCode: res.statusCode, data: JSON.parse(data) });
                } catch (e) {
                    resolve({ statusCode: res.statusCode, data: null, raw: data });
                }
            });
        });
        req.on('error', reject);
        if (postData) req.write(postData);
        req.end();
    });
}

async function runTests() {
    global.testResults = [];
    global.testFailures = [];

    console.log('========================================');
    console.log('  工程化落地 - 新增功能测试报告');
    console.log('========================================\n');

    const baseOptions = {
        hostname: '127.0.0.1',
        port: 4396,
        headers: { 'Content-Type': 'application/json' }
    };

    console.log('━━━ 测试1: 抓取质量评估 API ━━━\n');

    console.log('  不同抓取场景的评估结果:');

    const testCases = [
        { name: '完美抓取', bendAngle: 75, gripForce: 15, contactCount: 3, isBuckled: false, expectedMinScore: 80 },
        { name: '良好抓取', bendAngle: 60, gripForce: 10, contactCount: 2, isBuckled: false, expectedMinScore: 60 },
        { name: '抓取力不足', bendAngle: 50, gripForce: 2, contactCount: 2, isBuckled: false, expectedMaxScore: 60 },
        { name: '屈曲失稳', bendAngle: 80, gripForce: 12, contactCount: 3, isBuckled: true, expectedMaxScore: 75 },
        { name: '接触不足', bendAngle: 40, gripForce: 8, contactCount: 1, isBuckled: false, expectedMaxScore: 65 },
        { name: '角度不足', bendAngle: 15, gripForce: 5, contactCount: 0, isBuckled: false, expectedMaxScore: 50 }
    ];

    for (const tc of testCases) {
        const res = await makeRequest({
            ...baseOptions,
            path: '/api/evaluate',
            method: 'POST'
        }, JSON.stringify(tc));

        assert(
            res.statusCode === 200 && res.data && res.data.success,
            `${tc.name}: API返回成功`,
            `status=${res.statusCode}`
        );

        if (res.data && res.data.evaluation) {
            const evalData = res.data.evaluation;
            const score = evalData.total;

            console.log(`    ${tc.name}: 评分=${score}, 等级=${evalData.grade}, 成功=${evalData.success}`);
            console.log(`      角度分: ${evalData.angleScore.toFixed(0)}, 力分: ${evalData.forceScore.toFixed(0)}, 接触分: ${evalData.contactScore.toFixed(0)}, 稳定分: ${evalData.stabilityScore.toFixed(0)}`);
            console.log(`      详情: ${evalData.details}`);

            if (tc.expectedMinScore !== undefined) {
                assert(
                    score >= tc.expectedMinScore,
                    `${tc.name}: 评分 ≥ ${tc.expectedMinScore}`,
                    `实际=${score}`
                );
            }
            if (tc.expectedMaxScore !== undefined) {
                assert(
                    score <= tc.expectedMaxScore,
                    `${tc.name}: 评分 ≤ ${tc.expectedMaxScore}`,
                    `实际=${score}`
                );
            }

            assert(
                ['A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D', 'F'].includes(evalData.grade),
                `${tc.name}: 等级格式正确`,
                `等级=${evalData.grade}`
            );
        }
    }

    console.log('');
    console.log('━━━ 测试2: 参数优化 API (遗传算法) ━━━\n');

    const targetForce = 15;
    const optRes = await makeRequest({
        ...baseOptions,
        path: `/api/optimize?targetForce=${targetForce}&maxIterations=20&populationSize=15`,
        method: 'GET'
    });

    assert(
        optRes.statusCode === 200 && optRes.data && optRes.data.success,
        '参数优化API返回成功',
        `status=${optRes.statusCode}`
    );

    if (optRes.data && optRes.data.success) {
        const best = optRes.data.bestIndividual;
        console.log('  最优个体:');
        console.log(`    气压: ${best.pressure} kPa`);
        console.log(`    刚度: ${best.stiffness} MPa`);
        console.log(`    抓取力: ${best.gripForce} N (目标: ${targetForce}N)`);
        console.log(`    弯曲角: ${best.bendAngle}°`);
        console.log(`    屈曲: ${best.isBuckled ? '是' : '否'}`);
        console.log(`    适应度: ${best.fitness}%`);
        console.log(`    迭代次数: ${optRes.data.iterations}`);

        assert(
            best.pressure >= 10 && best.pressure <= 80,
            '优化气压在合理范围',
            `P=${best.pressure}kPa`
        );

        assert(
            best.stiffness >= 10 && best.stiffness <= 100,
            '优化刚度在合理范围',
            `E=${best.stiffness}MPa`
        );

        assert(
            best.fitness >= 10,
            '优化适应度 ≥ 10%',
            `fitness=${best.fitness}%`
        );

        assert(
            Math.abs(best.gripForce - targetForce) <= 15,
            `抓取力接近目标 ${targetForce}N`,
            `误差=${Math.abs(best.gripForce - targetForce).toFixed(2)}N`
        );

        if (optRes.data.history && optRes.data.history.length > 0) {
            const firstFitness = optRes.data.history[0].bestFitness;
            const lastFitness = optRes.data.history[optRes.data.history.length - 1].bestFitness;
            console.log(`  适应度进化: ${firstFitness.toFixed(1)}% → ${lastFitness.toFixed(1)}%`);

            assert(
                lastFitness >= firstFitness,
                '遗传算法进化有效',
                `${firstFitness.toFixed(1)}% → ${lastFitness.toFixed(1)}%`
            );
        }
    }

    console.log('');
    console.log('━━━ 测试3: 曲线数据 API ━━━\n');

    const stiffness = 50;
    const curveRes = await makeRequest({
        ...baseOptions,
        path: `/api/curves?stiffness=${stiffness}`,
        method: 'GET'
    });

    assert(
        curveRes.statusCode === 200 && curveRes.data && curveRes.data.success,
        '曲线数据API返回成功',
        `status=${curveRes.statusCode}`
    );

    if (curveRes.data && curveRes.data.success) {
        const { pressure, bendAngle, gripForce, criticalPressure } = curveRes.data;

        console.log(`  数据点数: ${pressure.length}`);
        console.log(`  气压范围: ${pressure[0]} - ${pressure[pressure.length - 1]} kPa`);
        console.log(`  弯曲角范围: ${bendAngle[0]}° - ${bendAngle[bendAngle.length - 1]}°`);
        console.log(`  抓取力范围: ${gripForce[0]}N - ${gripForce[gripForce.length - 1]}N`);
        console.log(`  临界压力: ${criticalPressure[0]} kPa`);

        assert(
            pressure.length === bendAngle.length && bendAngle.length === gripForce.length,
            '各曲线数据长度一致',
            `长度=${pressure.length}`
        );

        assert(
            pressure[0] === 0 && pressure[pressure.length - 1] === 100,
            '气压范围正确 (0-100kPa)',
            `范围=${pressure[0]}-${pressure[pressure.length - 1]}kPa`
        );

        let angleIncreasing = true;
        let forceIncreasing = true;
        for (let i = 1; i < bendAngle.length; i++) {
            if (bendAngle[i] < bendAngle[i - 1]) angleIncreasing = false;
            if (gripForce[i] < gripForce[i - 1]) forceIncreasing = false;
        }

        assert(
            angleIncreasing,
            '弯曲角随气压单调递增',
            angleIncreasing ? '是' : '否'
        );

        assert(
            forceIncreasing,
            '抓取力随气压单调递增',
            forceIncreasing ? '是' : '否'
        );
    }

    console.log('');
    console.log('━━━ 测试4: 自动评估 API ━━━\n');

    const autoEvalRes = await makeRequest({
        ...baseOptions,
        path: '/api/auto-evaluate',
        method: 'POST'
    }, JSON.stringify({ stiffness: 50, contactPenetration: 5 }));

    assert(
        autoEvalRes.statusCode === 200 && autoEvalRes.data && autoEvalRes.data.success,
        '自动评估API返回成功',
        `status=${autoEvalRes.statusCode}`
    );

    if (autoEvalRes.data && autoEvalRes.data.success) {
        const { results, bestResult, summary } = autoEvalRes.data;

        console.log(`  测试点数: ${summary.totalTests}`);
        console.log(`  成功抓取数: ${summary.successCount}`);
        console.log(`  平均评分: ${summary.averageScore}`);
        console.log(`  最佳结果: P=${bestResult.pressure}kPa, 评分=${bestResult.evaluation.total} (${bestResult.evaluation.grade})`);

        assert(
            results.length === summary.totalTests,
            '结果数量一致',
            `${results.length} = ${summary.totalTests}`
        );

        assert(
            summary.averageScore >= 0 && summary.averageScore <= 100,
            '平均评分在合理范围',
            `${summary.averageScore}`
        );

        assert(
            bestResult.evaluation.total >= summary.averageScore,
            '最佳结果 ≥ 平均结果',
            `${bestResult.evaluation.total} ≥ ${summary.averageScore}`
        );

        let allHaveEvaluation = true;
        for (const r of results) {
            if (!r.evaluation || typeof r.evaluation.total !== 'number') {
                allHaveEvaluation = false;
                break;
            }
        }

        assert(
            allHaveEvaluation,
            '所有测试点都有评估结果',
            allHaveEvaluation ? '是' : '否'
        );
    }

    console.log('');
    console.log('━━━ 测试5: 评估边界条件 ━━━\n');

    const badRes = await makeRequest({
        ...baseOptions,
        path: '/api/evaluate',
        method: 'POST'
    }, JSON.stringify({}));

    assert(
        badRes.statusCode === 400,
        '缺少参数返回400错误',
        `status=${badRes.statusCode}`
    );

    console.log('');
    console.log('========================================');
    console.log('  测试结果汇总');
    console.log('========================================\n');

    const results = global.testResults;
    const passed = results.filter(r => r.pass).length;
    const failed = results.filter(r => !r.pass).length;

    console.log(`  总计: ${results.length}  通过: ${passed}  失败: ${failed}\n`);

    if (failed > 0) {
        console.log('❌ 失败用例明细:\n');
        global.testFailures.forEach((f, i) => {
            console.log(`  ${i + 1}. ${f.name}`);
            console.log(`     详情: ${f.detail}\n`);
        });
        process.exit(1);
    } else {
        console.log('🎉 全部测试通过！工程化功能验证完成。\n');
        process.exit(0);
    }
}

const serverProcess = require('child_process').spawn('node', ['server/server.js'], {
    cwd: __dirname + '/..'
});

serverProcess.stdout.on('data', (data) => {
    if (data.toString().includes('Server running')) {
        setTimeout(runTests, 1000);
    }
});

serverProcess.stderr.on('data', (data) => {
    console.error('Server error:', data.toString());
});

process.on('exit', () => {
    serverProcess.kill();
});
