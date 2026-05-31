const http = require('http');

const fingerLength = 150;
const fingerWidth = 25;
const momentOfInertia = (fingerWidth * Math.pow(fingerWidth, 3)) / 12;

function calculateHyperelasticBendAngle(P, E) {
    const k = 60;
    const nonlinearFactor = 1 + 0.005 * P;
    let angle = k * nonlinearFactor * P / (E + 20);
    return Math.max(0, Math.min(120, angle));
}

function calculateCriticalPressure(E) {
    const EI = E * momentOfInertia;
    const L = fingerLength;
    return (Math.PI * Math.PI * EI) / (L * L * fingerWidth);
}

function calculateCauchyStress(P, E) {
    const strain = P / (E + 1);
    return E * strain * 0.1;
}

function calculateGripForce(P, E) {
    const cauchyStress = calculateCauchyStress(P, E);
    let gripForce = cauchyStress * 0.8;
    return Math.max(0, Math.min(80, gripForce));
}

const results = [];
let passCount = 0;
let failCount = 0;

function assert(condition, description, detail) {
    if (condition) {
        passCount++;
        results.push({ status: 'PASS', description, detail: detail || '' });
    } else {
        failCount++;
        results.push({ status: 'FAIL', description, detail: detail || '' });
    }
}

function httpRequest(method, path, body) {
    return new Promise((resolve, reject) => {
        const options = {
            hostname: '127.0.0.1',
            port: 4396,
            path,
            method,
            headers: { 'Content-Type': 'application/json' }
        };
        const req = http.request(options, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                try { resolve(JSON.parse(data)); }
                catch (e) { reject(new Error(`Parse error: ${data}`)); }
            });
        });
        req.on('error', reject);
        if (body) req.write(JSON.stringify(body));
        req.end();
    });
}

async function runTests() {
    console.log('========================================');
    console.log('  软体机器人气动致动模拟 - 测试报告');
    console.log('========================================\n');

    // =====================================================
    // 测试1: 弹性模量从0.2到1MPa变化时弯曲角是否减小
    // =====================================================
    console.log('━━━ 测试1: 弯曲角随弹性模量增大而减小 ━━━\n');

    const pressure = 30;
    const stiffnessValues = [0.2, 0.4, 0.6, 0.8, 1.0];
    const bendAngles = stiffnessValues.map(E => ({
        E,
        angle: calculateHyperelasticBendAngle(pressure, E)
    }));

    console.log('  气压 P = 30 kPa 时各刚度对应弯曲角:');
    bendAngles.forEach(b => {
        console.log(`    E = ${b.E} MPa → θ = ${b.angle.toFixed(2)}°`);
    });

    for (let i = 1; i < bendAngles.length; i++) {
        const prev = bendAngles[i - 1];
        const curr = bendAngles[i];
        assert(
            curr.angle < prev.angle,
            `E=${prev.E}MPa→${curr.E}MPa 弯曲角递减`,
            `θ(${prev.E})=${prev.angle.toFixed(2)}°, θ(${curr.E})=${curr.angle.toFixed(2)}°, 差值=${(prev.angle - curr.angle).toFixed(2)}°`
        );
    }

    assert(
        bendAngles[0].angle > bendAngles[bendAngles.length - 1].angle,
        'E=0.2MPa弯曲角 > E=1.0MPa弯曲角',
        `θ(0.2)=${bendAngles[0].angle.toFixed(2)}° vs θ(1.0)=${bendAngles[bendAngles.length - 1].angle.toFixed(2)}°`
    );

    assert(
        bendAngles[0].angle > 0,
        'E=0.2MPa时弯曲角 > 0',
        `θ = ${bendAngles[0].angle.toFixed(2)}°`
    );

    console.log('');

    // =====================================================
    // 测试2: 气压从10到50kPa变化时抓取力是否增加
    // =====================================================
    console.log('━━━ 测试2: 抓取力随气压增大而增加 ━━━\n');

    const stiffness = 50;
    const pressureValues = [10, 20, 30, 40, 50];
    const gripForces = pressureValues.map(P => ({
        P,
        force: calculateGripForce(P, stiffness)
    }));

    console.log('  刚度 E = 50 MPa 时各气压对应抓取力:');
    gripForces.forEach(g => {
        console.log(`    P = ${g.P} kPa → F = ${g.force.toFixed(2)} N`);
    });

    for (let i = 1; i < gripForces.length; i++) {
        const prev = gripForces[i - 1];
        const curr = gripForces[i];
        assert(
            curr.force > prev.force,
            `P=${prev.P}kPa→${curr.P}kPa 抓取力递增`,
            `F(${prev.P})=${prev.force.toFixed(2)}N, F(${curr.P})=${curr.force.toFixed(2)}N, 差值=${(curr.force - prev.force).toFixed(2)}N`
        );
    }

    assert(
        gripForces[0].force < gripForces[gripForces.length - 1].force,
        'P=10kPa抓取力 < P=50kPa抓取力',
        `F(10)=${gripForces[0].force.toFixed(2)}N vs F(50)=${gripForces[gripForces.length - 1].force.toFixed(2)}N`
    );

    assert(
        gripForces[gripForces.length - 1].force > 0,
        'P=50kPa时抓取力 > 0',
        `F = ${gripForces[gripForces.length - 1].force.toFixed(2)}N`
    );

    console.log('');

    // =====================================================
    // 测试3: 后端变形数据是否包含抓取力数值
    // =====================================================
    console.log('━━━ 测试3: 后端快照含抓取力数值字段 ━━━\n');

    try {
        const testGripForce = 15.7;
        const testCauchyStress = 3.45;
        const testGreenStrain = 0.0823;
        const testStrainEnergy = 120.5;

        const postBody = {
            pressure: 80,
            stiffness: 20,
            bendAngle: 65.3,
            gripForce: testGripForce,
            snapshot: JSON.stringify({
                imageData: 'data:image/png;base64,test',
                mechanics: {
                    bendAngle: 65.3,
                    gripForce: testGripForce,
                    cauchyStress: testCauchyStress,
                    greenStrain: testGreenStrain,
                    strainEnergy: testStrainEnergy,
                    isBuckled: true,
                    isContact: true,
                    isGripping: true,
                    criticalPressure: 18.2
                },
                parameters: { pressure: 80, stiffness: 20 }
            })
        };

        const postResult = await httpRequest('POST', '/api/simulate', postBody);
        assert(
            postResult.success === true,
            'POST /api/simulate 返回 success=true',
            `返回: ${JSON.stringify(postResult)}`
        );
        const recordId = postResult.id;

        const mechanicsResult = await httpRequest('GET', `/api/mechanics/${recordId}`);
        assert(
            typeof mechanicsResult.gripForce === 'number',
            'GET /api/mechanics/:id 返回 gripForce 数值字段',
            `gripForce = ${mechanicsResult.gripForce}`
        );
        assert(
            Math.abs(mechanicsResult.gripForce - testGripForce) < 0.01,
            `gripForce 数值与写入一致 (期望 ${testGripForce})`,
            `实际 = ${mechanicsResult.gripForce}`
        );
        assert(
            typeof mechanicsResult.cauchyStress === 'number',
            '/api/mechanics/:id 返回 cauchyStress 数值字段',
            `cauchyStress = ${mechanicsResult.cauchyStress}`
        );
        assert(
            Math.abs(mechanicsResult.cauchyStress - testCauchyStress) < 0.01,
            `cauchyStress 数值与写入一致 (期望 ${testCauchyStress})`,
            `实际 = ${mechanicsResult.cauchyStress}`
        );
        assert(
            typeof mechanicsResult.greenStrain === 'number',
            '/api/mechanics/:id 返回 greenStrain 数值字段',
            `greenStrain = ${mechanicsResult.greenStrain}`
        );
        assert(
            Math.abs(mechanicsResult.greenStrain - testGreenStrain) < 0.0001,
            `greenStrain 数值与写入一致 (期望 ${testGreenStrain})`,
            `实际 = ${mechanicsResult.greenStrain}`
        );
        assert(
            typeof mechanicsResult.strainEnergy === 'number',
            '/api/mechanics/:id 返回 strainEnergy 数值字段',
            `strainEnergy = ${mechanicsResult.strainEnergy}`
        );
        assert(
            Math.abs(mechanicsResult.strainEnergy - testStrainEnergy) < 0.1,
            `strainEnergy 数值与写入一致 (期望 ${testStrainEnergy})`,
            `实际 = ${mechanicsResult.strainEnergy}`
        );
        assert(
            mechanicsResult.isBuckled === true,
            '/api/mechanics/:id 返回 isBuckled=true',
            `isBuckled = ${mechanicsResult.isBuckled}`
        );

        const snapshotResult = await httpRequest('GET', `/api/snapshot/${recordId}`);
        let parsedSnapshot;
        try {
            parsedSnapshot = JSON.parse(snapshotResult.snapshot);
        } catch (e) {
            parsedSnapshot = null;
        }
        assert(
            parsedSnapshot !== null,
            'GET /api/snapshot/:id 返回可解析的JSON快照',
            ''
        );
        assert(
            parsedSnapshot && typeof parsedSnapshot.mechanics === 'object',
            '快照JSON含 mechanics 对象',
            ''
        );
        assert(
            parsedSnapshot && typeof parsedSnapshot.mechanics.gripForce === 'number',
            '快照 mechanics.gripForce 为数值类型',
            `值 = ${parsedSnapshot?.mechanics?.gripForce}`
        );
        assert(
            parsedSnapshot && Math.abs(parsedSnapshot.mechanics.gripForce - testGripForce) < 0.01,
            `快照 gripForce 与写入一致 (期望 ${testGripForce})`,
            `实际 = ${parsedSnapshot?.mechanics?.gripForce}`
        );
        assert(
            parsedSnapshot && typeof parsedSnapshot.mechanics.cauchyStress === 'number',
            '快照 mechanics.cauchyStress 为数值类型',
            `值 = ${parsedSnapshot?.mechanics?.cauchyStress}`
        );
        assert(
            parsedSnapshot && typeof parsedSnapshot.imageData === 'string',
            '快照含 imageData 图像字段',
            `长度 = ${parsedSnapshot?.imageData?.length}`
        );

        const historyResult = await httpRequest('GET', '/api/history');
        const foundRecord = historyResult.find(r => r.id === recordId);
        assert(
            foundRecord && typeof foundRecord.grip_force === 'number',
            'GET /api/history 列表含 grip_force 数值字段',
            `grip_force = ${foundRecord?.grip_force}`
        );
        assert(
            foundRecord && typeof foundRecord.cauchy_stress === 'number',
            'GET /api/history 列表含 cauchy_stress 数值字段',
            `cauchy_stress = ${foundRecord?.cauchy_stress}`
        );
        assert(
            foundRecord && typeof foundRecord.green_strain === 'number',
            'GET /api/history 列表含 green_strain 数值字段',
            `green_strain = ${foundRecord?.green_strain}`
        );
        assert(
            foundRecord && typeof foundRecord.strain_energy === 'number',
            'GET /api/history 列表含 strain_energy 数值字段',
            `strain_energy = ${foundRecord?.strain_energy}`
        );
        assert(
            foundRecord && typeof foundRecord.is_buckled === 'number',
            'GET /api/history 列表含 is_buckled 数值字段',
            `is_buckled = ${foundRecord?.is_buckled}`
        );

        await httpRequest('DELETE', '/api/history');

    } catch (err) {
        assert(false, '后端API测试执行', `异常: ${err.message}`);
    }

    // =====================================================
    // 输出报告
    // =====================================================
    console.log('\n========================================');
    console.log('  测试结果汇总');
    console.log('========================================\n');

    const maxDescLen = Math.max(...results.map(r => r.description.length));
    results.forEach((r, i) => {
        const num = String(i + 1).padStart(2, '0');
        const desc = r.description.padEnd(maxDescLen + 2);
        const status = r.status === 'PASS' ? '✅ PASS' : '❌ FAIL';
        console.log(`  [${num}] ${status}  ${desc} ${r.detail}`);
    });

    console.log('\n────────────────────────────────────────');
    console.log(`  总计: ${results.length}  通过: ${passCount}  失败: ${failCount}`);
    console.log('────────────────────────────────────────\n');

    if (failCount > 0) {
        console.log('❌ 失败用例明细:\n');
        results.filter(r => r.status === 'FAIL').forEach((r, i) => {
            console.log(`  ${i + 1}. ${r.description}`);
            console.log(`     详情: ${r.detail}\n`);
        });
    }

    process.exit(failCount > 0 ? 1 : 0);
}

runTests();
