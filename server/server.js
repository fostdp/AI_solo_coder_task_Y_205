const express = require('express');
const cors = require('cors');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const app = express();
const PORT = 4396;

app.use(cors());
app.use(express.json({ limit: '20mb' }));
app.use(express.static(path.join(__dirname, '../client')));

const db = new sqlite3.Database('./simulations.db');

function evaluateGraspQuality(bendAngle, gripForce, contactCount, isBuckled, fingerCount = 3) {
    const scores = {
        angleScore: 0,
        forceScore: 0,
        contactScore: 0,
        stabilityScore: 0,
        total: 0,
        grade: 'F',
        details: '',
        success: false
    };

    scores.angleScore = Math.min(100, Math.max(0, (bendAngle / 90) * 100));
    if (bendAngle < 20) scores.angleScore *= 0.3;
    if (bendAngle > 120) scores.angleScore *= 0.8;

    const idealForce = 15;
    const forceRatio = gripForce / idealForce;
    if (forceRatio < 0.3) {
        scores.forceScore = forceRatio * 100;
    } else if (forceRatio <= 1.5) {
        scores.forceScore = 100 - Math.abs(forceRatio - 1) * 50;
    } else {
        scores.forceScore = Math.max(0, 100 - (forceRatio - 1.5) * 40);
    }

    scores.contactScore = (contactCount / fingerCount) * 100;
    if (contactCount >= 2) scores.contactScore += 10;
    scores.contactScore = Math.min(100, scores.contactScore);

    scores.stabilityScore = isBuckled ? 0 : 100;

    scores.total = Math.round(
        scores.angleScore * 0.25 +
        scores.forceScore * 0.35 +
        scores.contactScore * 0.2 +
        scores.stabilityScore * 0.2
    );

    if (scores.total >= 90) scores.grade = 'A+';
    else if (scores.total >= 85) scores.grade = 'A';
    else if (scores.total >= 80) scores.grade = 'A-';
    else if (scores.total >= 75) scores.grade = 'B+';
    else if (scores.total >= 70) scores.grade = 'B';
    else if (scores.total >= 65) scores.grade = 'B-';
    else if (scores.total >= 60) scores.grade = 'C+';
    else if (scores.total >= 55) scores.grade = 'C';
    else if (scores.total >= 50) scores.grade = 'C-';
    else if (scores.total >= 40) scores.grade = 'D';
    else scores.grade = 'F';

    scores.success = scores.total >= 60 && contactCount >= 2 && !isBuckled;

    const issues = [];
    if (bendAngle < 20) issues.push('弯曲角度不足');
    if (gripForce < 3) issues.push('抓取力过小');
    if (gripForce > 30) issues.push('抓取力过大(可能损伤物体)');
    if (contactCount < 2) issues.push('接触手指数量不足');
    if (isBuckled) issues.push('发生屈曲失稳');
    scores.details = issues.length > 0 ? issues.join('; ') : '抓取状态良好';

    return scores;
}

function runGeneticOptimization(targetForce = 15, maxIterations = 50, populationSize = 30) {
    const SoftMechanicsModel = require('../client/soft_mechanics.js');

    function createIndividual() {
        return {
            pressure: 10 + Math.random() * 70,
            stiffness: 10 + Math.random() * 90,
            fitness: 0
        };
    }

    function calculateFitness(individual) {
        const model = new SoftMechanicsModel();
        const P = individual.pressure;
        const E = individual.stiffness;

        model.state.bendAngle = 0;
        for (let i = 0; i < 200; i++) {
            model.calculateBendingAngle(P, E);
        }

        const bendAngle = model.state.bendAngle;
        const contactPenetration = 5;
        const gripForce = model.calculateGripForce(P, E, contactPenetration);
        const { isBuckled } = model.calculateBuckling(P, E, 1000);

        const forceError = Math.abs(gripForce - targetForce);
        const forceFitness = Math.max(0, 100 - forceError * 8);
        const angleFitness = bendAngle >= 30 && bendAngle <= 100 ? 100 : Math.max(0, 100 - Math.abs(bendAngle - 60));
        const bucklingPenalty = isBuckled ? 80 : 0;

        individual.fitness = Math.max(0, forceFitness * 0.7 + angleFitness * 0.3 - bucklingPenalty);
        individual.gripForce = gripForce;
        individual.bendAngle = bendAngle;
        individual.isBuckled = isBuckled;

        return individual.fitness;
    }

    function crossover(parent1, parent2) {
        const alpha = Math.random();
        return {
            pressure: alpha * parent1.pressure + (1 - alpha) * parent2.pressure,
            stiffness: alpha * parent1.stiffness + (1 - alpha) * parent2.stiffness,
            fitness: 0
        };
    }

    function mutate(individual, mutationRate = 0.1) {
        if (Math.random() < mutationRate) {
            individual.pressure += (Math.random() - 0.5) * 20;
            individual.pressure = Math.max(10, Math.min(80, individual.pressure));
        }
        if (Math.random() < mutationRate) {
            individual.stiffness += (Math.random() - 0.5) * 20;
            individual.stiffness = Math.max(10, Math.min(100, individual.stiffness));
        }
        return individual;
    }

    let population = [];
    for (let i = 0; i < populationSize; i++) {
        const ind = createIndividual();
        calculateFitness(ind);
        population.push(ind);
    }

    const history = [];

    for (let iter = 0; iter < maxIterations; iter++) {
        population.sort((a, b) => b.fitness - a.fitness);

        history.push({
            iteration: iter + 1,
            bestFitness: population[0].fitness,
            avgFitness: population.reduce((s, i) => s + i.fitness, 0) / population.length,
            bestPressure: population[0].pressure,
            bestStiffness: population[0].stiffness
        });

        if (population[0].fitness >= 95) break;

        const newPopulation = [];

        const eliteCount = Math.floor(populationSize * 0.2);
        for (let i = 0; i < eliteCount; i++) {
            newPopulation.push({ ...population[i] });
        }

        while (newPopulation.length < populationSize) {
            const tournament = () => {
                const candidates = [
                    population[Math.floor(Math.random() * population.length)],
                    population[Math.floor(Math.random() * population.length)]
                ];
                return candidates.sort((a, b) => b.fitness - a.fitness)[0];
            };

            const parent1 = tournament();
            const parent2 = tournament();
            let child = crossover(parent1, parent2);
            child = mutate(child, 0.15);
            calculateFitness(child);
            newPopulation.push(child);
        }

        population = newPopulation;
    }

    population.sort((a, b) => b.fitness - a.fitness);

    return {
        bestIndividual: {
            pressure: Math.round(population[0].pressure * 10) / 10,
            stiffness: Math.round(population[0].stiffness * 10) / 10,
            gripForce: Math.round(population[0].gripForce * 100) / 100,
            bendAngle: Math.round(population[0].bendAngle * 10) / 10,
            isBuckled: population[0].isBuckled,
            fitness: Math.round(population[0].fitness)
        },
        history,
        iterations: history.length,
        targetForce
    };
}

db.serialize(() => {
  db.run(`
    CREATE TABLE IF NOT EXISTS simulations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pressure REAL NOT NULL,
      stiffness REAL NOT NULL,
      bend_angle REAL NOT NULL,
      grip_force REAL NOT NULL,
      cauchy_stress REAL DEFAULT 0,
      green_strain REAL DEFAULT 0,
      strain_energy REAL DEFAULT 0,
      tangent_modulus REAL DEFAULT 0,
      is_buckled INTEGER DEFAULT 0,
      contact_depth REAL DEFAULT 0,
      lambda_stretch REAL DEFAULT 1,
      critical_pressure REAL DEFAULT 0,
      snapshot TEXT,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  db.run(`ALTER TABLE simulations ADD COLUMN IF NOT EXISTS cauchy_stress REAL DEFAULT 0`, () => {});
  db.run(`ALTER TABLE simulations ADD COLUMN IF NOT EXISTS green_strain REAL DEFAULT 0`, () => {});
  db.run(`ALTER TABLE simulations ADD COLUMN IF NOT EXISTS strain_energy REAL DEFAULT 0`, () => {});
  db.run(`ALTER TABLE simulations ADD COLUMN IF NOT EXISTS tangent_modulus REAL DEFAULT 0`, () => {});
  db.run(`ALTER TABLE simulations ADD COLUMN IF NOT EXISTS contact_depth REAL DEFAULT 0`, () => {});
  db.run(`ALTER TABLE simulations ADD COLUMN IF NOT EXISTS lambda_stretch REAL DEFAULT 1`, () => {});
  db.run(`ALTER TABLE simulations ADD COLUMN IF NOT EXISTS critical_pressure REAL DEFAULT 0`, () => {});

  db.run(`
    CREATE TABLE IF NOT EXISTS material_models (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      C10 REAL NOT NULL,
      C20 REAL NOT NULL,
      C30 REAL NOT NULL,
      nu REAL NOT NULL,
      D1 REAL NOT NULL,
      contact_stiffness REAL NOT NULL,
      damping_coeff REAL NOT NULL,
      friction_coeff REAL NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  const stmt = db.prepare(`SELECT COUNT(*) as count FROM material_models`);
  stmt.get((err, row) => {
    if (!err && row.count === 0) {
      const defaultModels = [
        ['硅胶 - 软', 0.1, -0.02, 0.004, 0.45, 0.02, 0.008, 0.05, 0.3],
        ['硅胶 - 中', 0.5, -0.1, 0.02, 0.45, 0.01, 0.016, 0.05, 0.3],
        ['硅胶 - 硬', 1.0, -0.2, 0.04, 0.45, 0.005, 0.032, 0.05, 0.3],
        ['聚氨酯', 0.8, -0.15, 0.03, 0.42, 0.008, 0.025, 0.08, 0.4],
        ['橡胶', 0.3, -0.06, 0.012, 0.47, 0.015, 0.01, 0.06, 0.5]
      ];

      const insertStmt = db.prepare(`
        INSERT INTO material_models
        (name, C10, C20, C30, nu, D1, contact_stiffness, damping_coeff, friction_coeff)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      defaultModels.forEach(model => insertStmt.run(...model));
      insertStmt.finalize();
    }
  });
  stmt.finalize();
});

app.post('/api/simulate', (req, res) => {
  const {
    pressure, stiffness, bendAngle, gripForce,
    cauchyStress, greenStrain, strainEnergy,
    tangentModulus, isBuckled, contactDepth,
    lambda, criticalPressure, snapshot
  } = req.body;

  const stmt = db.prepare(`
    INSERT INTO simulations
    (pressure, stiffness, bend_angle, grip_force, cauchy_stress, green_strain,
     strain_energy, tangent_modulus, is_buckled, contact_depth, lambda_stretch,
     critical_pressure, snapshot)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    pressure, stiffness, bendAngle, gripForce,
    cauchyStress || 0, greenStrain || 0, strainEnergy || 0,
    tangentModulus || 0, isBuckled ? 1 : 0, contactDepth || 0,
    lambda || 1, criticalPressure || 0,
    snapshot,
    function(err) {
      if (err) {
        res.status(500).json({ error: err.message });
        return;
      }
      res.json({ id: this.lastID, success: true });
    }
  );
  stmt.finalize();
});

app.get('/api/history', (req, res) => {
  const limit = parseInt(req.query.limit) || 50;
  db.all(`
    SELECT id, pressure, stiffness, bend_angle, grip_force,
           cauchy_stress, green_strain, strain_energy, tangent_modulus,
           is_buckled, contact_depth, lambda_stretch, critical_pressure, timestamp
    FROM simulations
    ORDER BY timestamp DESC
    LIMIT ?
  `, [limit], (err, rows) => {
    if (err) {
      res.status(500).json({ error: err.message });
      return;
    }
    res.json(rows);
  });
});

app.get('/api/mechanics/:id', (req, res) => {
  db.get(`
    SELECT id, pressure, stiffness, bend_angle, grip_force,
           cauchy_stress, green_strain, strain_energy, tangent_modulus,
           is_buckled, contact_depth, lambda_stretch, critical_pressure
    FROM simulations WHERE id = ?
  `, [req.params.id], (err, row) => {
    if (err) {
      res.status(500).json({ error: err.message });
      return;
    }
    if (row) {
      res.json({
        id: row.id,
        pressure: row.pressure,
        stiffness: row.stiffness,
        bendAngle: row.bend_angle,
        gripForce: row.grip_force,
        cauchyStress: row.cauchy_stress,
        greenStrain: row.green_strain,
        strainEnergy: row.strain_energy,
        tangentModulus: row.tangent_modulus,
        isBuckled: row.is_buckled === 1,
        contactDepth: row.contact_depth,
        lambdaStretch: row.lambda_stretch,
        criticalPressure: row.critical_pressure
      });
    } else {
      res.status(404).json({ error: 'Record not found' });
    }
  });
});

app.get('/api/snapshot/:id', (req, res) => {
  db.get(`
    SELECT snapshot FROM simulations WHERE id = ?
  `, [req.params.id], (err, row) => {
    if (err) {
      res.status(500).json({ error: err.message });
      return;
    }
    if (row) {
      res.json({ snapshot: row.snapshot });
    } else {
      res.status(404).json({ error: 'Snapshot not found' });
    }
  });
});

app.get('/api/materials', (req, res) => {
  db.all(`
    SELECT * FROM material_models ORDER BY id
  `, [], (err, rows) => {
    if (err) {
      res.status(500).json({ error: err.message });
      return;
    }
    res.json(rows);
  });
});

app.post('/api/materials', (req, res) => {
  const { name, C10, C20, C30, nu, D1, contact_stiffness, damping_coeff, friction_coeff } = req.body;
  const stmt = db.prepare(`
    INSERT INTO material_models
    (name, C10, C20, C30, nu, D1, contact_stiffness, damping_coeff, friction_coeff)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(name, C10, C20, C30, nu, D1, contact_stiffness, damping_coeff, friction_coeff, function(err) {
    if (err) {
      res.status(500).json({ error: err.message });
      return;
    }
    res.json({ id: this.lastID, success: true });
  });
  stmt.finalize();
});

app.delete('/api/history', (req, res) => {
  db.run('DELETE FROM simulations', function(err) {
    if (err) {
      res.status(500).json({ error: err.message });
      return;
    }
    res.json({ success: true, message: 'All history cleared' });
  });
});

app.post('/api/evaluate', (req, res) => {
  const { bendAngle, gripForce, contactCount, isBuckled, fingerCount } = req.body;

  if (bendAngle === undefined || gripForce === undefined) {
    return res.status(400).json({ error: '缺少必要参数: bendAngle, gripForce' });
  }

  const evaluation = evaluateGraspQuality(
    bendAngle,
    gripForce,
    contactCount || 0,
    isBuckled || false,
    fingerCount || 3
  );

  res.json({
    success: true,
    evaluation,
    timestamp: new Date().toISOString()
  });
});

app.get('/api/optimize', (req, res) => {
  const targetForce = parseFloat(req.query.targetForce) || 15;
  const maxIterations = parseInt(req.query.maxIterations) || 30;
  const populationSize = parseInt(req.query.populationSize) || 20;

  try {
    const result = runGeneticOptimization(targetForce, maxIterations, populationSize);
    res.json({
      success: true,
      ...result
    });
  } catch (error) {
    console.error('Optimization error:', error);
    res.status(500).json({ error: '优化过程出错: ' + error.message });
  }
});

app.get('/api/curves', (req, res) => {
  const stiffness = parseFloat(req.query.stiffness) || 50;
  const SoftMechanicsModel = require('../client/soft_mechanics.js');
  const model = new SoftMechanicsModel();

  const pressureData = [];
  const bendAngleData = [];
  const gripForceData = [];
  const criticalPressure = [];

  for (let P = 0; P <= 100; P += 5) {
    model.state.bendAngle = 0;
    for (let i = 0; i < 200; i++) {
      model.calculateBendingAngle(P, stiffness);
    }

    const bendAngle = model.state.bendAngle;
    const gripForce = model.calculateGripForce(P, stiffness, 5);
    const { criticalPressure: Pcr } = model.calculateBuckling(P, stiffness, 1000);

    pressureData.push(P);
    bendAngleData.push(Math.round(bendAngle * 10) / 10);
    gripForceData.push(Math.round(gripForce * 100) / 100);
    criticalPressure.push(Math.round(Pcr * 10) / 10);
  }

  res.json({
    success: true,
    stiffness,
    pressure: pressureData,
    bendAngle: bendAngleData,
    gripForce: gripForceData,
    criticalPressure: criticalPressure
  });
});

app.post('/api/auto-evaluate', (req, res) => {
  const { stiffness = 50, contactPenetration = 5 } = req.body;
  const SoftMechanicsModel = require('../client/soft_mechanics.js');
  const model = new SoftMechanicsModel();

  const results = [];

  for (let P = 0; P <= 100; P += 10) {
    model.state.bendAngle = 0;
    for (let i = 0; i < 200; i++) {
      model.calculateBendingAngle(P, stiffness);
    }

    const bendAngle = model.state.bendAngle;
    const gripForce = model.calculateGripForce(P, stiffness, contactPenetration);
    const { isBuckled } = model.calculateBuckling(P, stiffness, 1000);
    const contactCount = bendAngle > 30 ? 3 : (bendAngle > 15 ? 1 : 0);

    const evaluation = evaluateGraspQuality(bendAngle, gripForce, contactCount, isBuckled);

    results.push({
      pressure: P,
      bendAngle: Math.round(bendAngle * 10) / 10,
      gripForce: Math.round(gripForce * 100) / 100,
      isBuckled,
      contactCount,
      evaluation
    });
  }

  const bestResult = results.reduce((best, curr) =>
    curr.evaluation.total > best.evaluation.total ? curr : best
  , results[0]);

  res.json({
    success: true,
    results,
    bestResult,
    summary: {
      totalTests: results.length,
      successCount: results.filter(r => r.evaluation.success).length,
      averageScore: Math.round(results.reduce((s, r) => s + r.evaluation.total, 0) / results.length)
    }
  });
});

app.listen(PORT, '127.0.0.1', () => {
  console.log(`Server running on http://127.0.0.1:${PORT}`);
  console.log(`Materials API: GET/POST http://127.0.0.1:${PORT}/api/materials`);
  console.log(`Evaluation API: POST http://127.0.0.1:${PORT}/api/evaluate`);
  console.log(`Optimization API: GET http://127.0.0.1:${PORT}/api/optimize`);
  console.log(`Curves API: GET http://127.0.0.1:${PORT}/api/curves`);
  console.log(`Auto-Evaluate API: POST http://127.0.0.1:${PORT}/api/auto-evaluate`);
});
