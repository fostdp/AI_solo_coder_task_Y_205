const http = require('http');
const SoftMechanicsModel = require('../client/soft_mechanics.js');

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
    console.log('  软体力学统一框架 - 重构测试报告');
    console.log('========================================\n');

    const model = new SoftMechanicsModel();

    // =====================================================
    // 测试1: SoftMechanicsModel 类架构验证
    // =====================================================
    console.log('━━━ 测试1: 统一框架架构验证 ━━━\n');

    assert(
        typeof model.calculateHyperelasticity === 'function',
        '模型包含 calculateHyperelasticity 方法',
        '超弹性计算已统一封装'
    );
    assert(
        typeof model.calculateContact === 'function',
        '模型包含 calculateContact 方法',
        '接触力学已统一封装'
    );
    assert(
        typeof model.calculateBuckling === 'function',
        '模型包含 calculateBuckling 方法',
        '屈曲分析已统一封装'
    );
    assert(
        typeof model.calculateGripForce === 'function',
        '模型包含 calculateGripForce 方法',
        '抓取力计算已统一封装'
    );
    assert(
        typeof model.update === 'function',
        '模型包含 update 统一入口',
        '所有计算通过 update() 调用'
    );
    assert(
        typeof model.getState === 'function',
        '模型包含 getState 方法',
        '状态查询接口'
    );
    assert(
        typeof model.getFullState === 'function',
        '模型包含 getFullState 方法',
        '完整状态序列化'
    );
    assert(
        typeof model.loadState === 'function',
        '模型包含 loadState 方法',
        '状态反序列化/恢复'
    );
    assert(
        model.geometry && model.material && model.contact && model.buckling && model.state,
        '模型包含五个核心模块',
        'geometry/material/contact/buckling/state'
    );
    assert(
        Array.isArray(model.history),
        '模型包含历史记录数组',
        '支持时间序列追踪'
    );

    console.log('');

    // =====================================================
    // 测试2: 超弹性 Yeoh 模型验证
    // =====================================================
    console.log('━━━ 测试2: Yeoh 超弹性模型验证 ━━━\n');

    const pressure = 30;
    const stiffnessValues = [0.2, 0.4, 0.6, 0.8, 1.0];
    const bendResults = stiffnessValues.map(E => {
        model.state.bendAngle = 0;
        for (let i = 0; i < 200; i++) {
            model.calculateBendingAngle(pressure, E);
        }
        model.calculateHyperelasticity(pressure, E);
        return {
            E,
            angle: model.state.bendAngle,
            stress: model.state.cauchyStress,
            strain: model.state.greenStrain,
            lambda: model.state.lambda
        };
    });

    console.log('  气压 P = 30 kPa 时各刚度对应弯曲角:');
    bendResults.forEach(b => {
        console.log(`    E = ${b.E} MPa → θ = ${b.angle.toFixed(2)}°, σ = ${b.stress.toFixed(3)}MPa, ε = ${b.strain.toFixed(4)}`);
    });

    for (let i = 1; i < bendResults.length; i++) {
        const prev = bendResults[i - 1];
        const curr = bendResults[i];
        assert(
            curr.angle < prev.angle,
            `E=${prev.E}→${curr.E}MPa 弯曲角递减 (超弹性)`,
            `θ(${prev.E})=${prev.angle.toFixed(2)}°, θ(${curr.E})=${curr.angle.toFixed(2)}°`
        );
    }

    assert(
        bendResults[0].angle > bendResults[bendResults.length - 1].angle,
        'E=0.2MPa弯曲角 > E=1.0MPa弯曲角',
        `θ(0.2)=${bendResults[0].angle.toFixed(2)}° vs θ(1.0)=${bendResults[bendResults.length - 1].angle.toFixed(2)}°`
    );
    assert(
        bendResults[0].stress > 0,
        'Cauchy 应力为正',
        `σ = ${bendResults[0].stress.toFixed(3)} MPa`
    );
    assert(
        bendResults[0].strain > 0,
        'Green 应变为正',
        `ε = ${bendResults[0].strain.toFixed(4)}`
    );
    assert(
        bendResults[0].lambda > 1,
        '主拉伸比 λ > 1',
        `λ = ${bendResults[0].lambda.toFixed(4)}`
    );

    console.log('');

    // =====================================================
    // 测试3: 非线性接触力学模型验证
    // =====================================================
    console.log('━━━ 测试3: 非线性接触力学验证 ━━━\n');

    const contactResults = [];
    for (let depth = 0; depth <= 10; depth += 2) {
        const res = model.calculateContact(depth);
        contactResults.push({ depth, ...res });
    }

    console.log('  不同嵌入深度的接触力:');
    contactResults.forEach(c => {
        console.log(`    深度 = ${c.depth} → 法向力 = ${c.normalForce.toFixed(2)}N, 接触力 = ${c.contactForce.toFixed(2)}N`);
    });

    assert(
        contactResults[0].normalForce === 0,
        '嵌入深度=0时接触力=0',
        `F = ${contactResults[0].normalForce} N`
    );

    for (let i = 1; i < contactResults.length; i++) {
        const prev = contactResults[i - 1];
        const curr = contactResults[i];
        assert(
            curr.normalForce > prev.normalForce,
            `深度=${prev.depth}→${curr.depth} 接触力递增`,
            `F(${prev.depth})=${prev.normalForce.toFixed(2)}N, F(${curr.depth})=${curr.normalForce.toFixed(2)}N`
        );
    }

    console.log('');

    // =====================================================
    // 测试4: 屈曲判据与后屈曲行为
    // =====================================================
    console.log('━━━ 测试4: 屈曲与后屈曲行为验证 ━━━\n');

    const bucklingResults = [];
    const testP = [10, 20, 30, 40, 50, 60, 70, 80];
    for (const P of testP) {
        const res = model.calculateBuckling(P, 20, P * 100);
        bucklingResults.push({ P, ...res });
    }

    console.log('  各气压下的屈曲状态 (E=20MPa):');
    bucklingResults.forEach(b => {
        console.log(`    P = ${b.P} kPa → 屈曲=${b.isBuckled}, Pcr=${b.criticalPressure.toFixed(1)}kPa, λ=${b.loadRatio.toFixed(2)}`);
    });

    const stableStates = bucklingResults.filter(b => !b.isBuckled);
    const buckledStates = bucklingResults.filter(b => b.isBuckled);

    assert(
        stableStates.length > 0,
        '存在稳定状态',
        `稳定压力范围: ${stableStates.map(b => b.P).join(', ')} kPa`
    );
    assert(
        buckledStates.length > 0,
        '存在屈曲状态',
        `屈曲压力范围: ${buckledStates.map(b => b.P).join(', ')} kPa`
    );

    if (stableStates.length > 0 && buckledStates.length > 0) {
        const maxStable = Math.max(...stableStates.map(b => b.P));
        const minBuckled = Math.min(...buckledStates.map(b => b.P));
        assert(
            maxStable < minBuckled,
            '屈曲压力阈值存在',
            `P < ${maxStable}kPa 稳定, P > ${minBuckled}kPa 屈曲`
        );
    }

    console.log('');

    // =====================================================
    // 测试5: 统一更新接口验证
    // =====================================================
    console.log('━━━ 测试5: 统一 update() 接口验证 ━━━\n');

    const testCases = [
        { P: 20, E: 50, penetration: 0, expected: { isContact: false, isGripping: false } },
        { P: 50, E: 50, penetration: 5, expected: { isContact: true, gripForce: '>0' } },
        { P: 70, E: 30, penetration: 8, expected: { bendAngle: '>20', isGripping: true } }
    ];

    for (let i = 0; i < testCases.length; i++) {
        const tc = testCases[i];
        const state = model.update(tc.P, tc.E, tc.penetration, 100);
        console.log(`  用例 ${i + 1}: P=${tc.P}kPa, E=${tc.E}MPa, 嵌入=${tc.penetration}`);
        console.log(`    → θ=${state.bendAngle.toFixed(1)}°, F=${state.gripForce.toFixed(2)}N, 接触=${state.isContact}, 抓取=${state.isGripping}, 屈曲=${state.isBuckled}`);

        if (tc.expected.isContact !== undefined) {
            assert(
                state.isContact === tc.expected.isContact,
                `用例${i + 1}: 接触状态正确`,
                `expected=${tc.expected.isContact}, actual=${state.isContact}`
            );
        }
        if (tc.expected.gripForce === '>0') {
            assert(
                state.gripForce > 0,
                `用例${i + 1}: 抓取力 > 0`,
                `F = ${state.gripForce.toFixed(2)} N`
            );
        }
        if (tc.expected.bendAngle === '>20') {
            assert(
                state.bendAngle > 20,
                `用例${i + 1}: 弯曲角 > 20°`,
                `θ = ${state.bendAngle.toFixed(1)}°`
            );
        }
    }

    console.log('');

    // =====================================================
    // 测试6: 刚度相关的变形和抓取力存储
    // =====================================================
    console.log('━━━ 测试6: 非线性刚度相关变形存储验证 ━━━\n');

    const gripForceResults = [];
    const pressureValues = [10, 20, 30, 40, 50];
    const stiffness = 50;
    for (const P of pressureValues) {
        model.calculateHyperelasticity(P, stiffness);
        const F = model.calculateGripForce(P, stiffness, 5);
        gripForceResults.push({ P, F });
    }

    console.log('  刚度 E = 50 MPa 时各气压对应抓取力:');
    gripForceResults.forEach(g => {
        console.log(`    P = ${g.P} kPa → F = ${g.F.toFixed(2)} N`);
    });

    for (let i = 1; i < gripForceResults.length; i++) {
        const prev = gripForceResults[i - 1];
        const curr = gripForceResults[i];
        assert(
            curr.F > prev.F,
            `P=${prev.P}→${curr.P}kPa 抓取力递增`,
            `F(${prev.P})=${prev.F.toFixed(2)}N, F(${curr.P})=${curr.F.toFixed(2)}N`
        );
    }

    assert(
        gripForceResults[0].F < gripForceResults[gripForceResults.length - 1].F,
        'P=10kPa抓取力 < P=50kPa抓取力',
        `F(10)=${gripForceResults[0].F.toFixed(2)}N vs F(50)=${gripForceResults[gripForceResults.length - 1].F.toFixed(2)}N`
    );

    console.log('');

    // =====================================================
    // 测试7: 后端新增字段与材料模型 API
    // =====================================================
    console.log('━━━ 测试7: 后端扩展字段与材料 API 验证 ━━━\n');

    try {
        const materials = await httpRequest('GET', '/api/materials');
        assert(
            Array.isArray(materials) && materials.length > 0,
            'GET /api/materials 返回材料列表',
            `返回 ${materials.length} 种材料`
        );

        const requiredFields = ['C10', 'C20', 'C30', 'nu', 'D1', 'contact_stiffness'];
        for (const field of requiredFields) {
            assert(
                typeof materials[0][field] === 'number',
                `材料模型包含 ${field} 字段`,
                `值 = ${materials[0][field]}`
            );
        }

        const testData = {
            pressure: 80,
            stiffness: 20,
            bendAngle: 65.3,
            gripForce: 15.7,
            cauchyStress: 3.45,
            greenStrain: 0.0823,
            strainEnergy: 120.5,
            tangentModulus: 25.6,
            isBuckled: 1,
            contactDepth: 3.2,
            lambda: 1.156,
            criticalPressure: 18.2,
            snapshot: JSON.stringify({
                imageData: 'data:image/png;base64,test',
                mechanics: {
                    bendAngle: 65.3,
                    gripForce: 15.7,
                    cauchyStress: 3.45,
                    tangentModulus: 25.6
                },
                modelState: model.getFullState()
            })
        };

        const postResult = await httpRequest('POST', '/api/simulate', testData);
        assert(
            postResult.success === true,
            'POST /api/simulate 支持扩展字段',
            `返回 ID = ${postResult.id}`
        );

        const mechanicsResult = await httpRequest('GET', `/api/mechanics/${postResult.id}`);
        const newFields = ['cauchyStress', 'greenStrain', 'strainEnergy', 'tangentModulus', 'contactDepth', 'lambdaStretch', 'criticalPressure'];
        for (const field of newFields) {
            assert(
                typeof mechanicsResult[field] === 'number',
                `/api/mechanics/:id 返回 ${field} 数值字段`,
                `${field} = ${mechanicsResult[field]}`
            );
        }
        assert(
            mechanicsResult.isBuckled === true,
            '/api/mechanics/:id 返回 isBuckled 布尔值',
            `isBuckled = ${mechanicsResult.isBuckled}`
        );

        const historyResult = await httpRequest('GET', '/api/history');
        const historyFields = ['cauchy_stress', 'green_strain', 'strain_energy', 'tangent_modulus', 'contact_depth', 'lambda_stretch', 'critical_pressure'];
        for (const field of historyFields) {
            assert(
                typeof historyResult[0][field] === 'number',
                `/api/history 列表包含 ${field} 字段`,
                `${field} = ${historyResult[0][field]}`
            );
        }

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
    } else {
        console.log('🎉 全部测试通过！统一框架重构完成。\n');
    }

    process.exit(failCount > 0 ? 1 : 0);
}

runTests();
