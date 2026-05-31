class SoftMechanicsModel {
    constructor(params = {}) {
        this.geometry = {
            fingerLength: params.fingerLength || 150,
            fingerWidth: params.fingerWidth || 25,
            fingerThickness: params.fingerThickness || 10,
            chamberArea: params.chamberArea || 312.5
        };

        this.momentOfInertia = (this.geometry.fingerThickness *
            Math.pow(this.geometry.fingerWidth, 3)) / 12;

        this.material = {
            C10: params.C10 || 0.5,
            C20: params.C20 || -0.1,
            C30: params.C30 || 0.02,
            nu: params.nu || 0.45,
            D1: params.D1 || 0.01
        };

        this.contact = {
            contactStiffness: params.contactStiffness || 0.8,
            dampingCoeff: params.dampingCoeff || 0.05,
            frictionCoeff: params.frictionCoeff || 0.3,
            contactExponent: params.contactExponent || 1.5
        };

        this.buckling = {
            imperfectionFactor: params.imperfectionFactor || 0.1,
            postBucklingStiffness: params.postBucklingStiffness || 0.3,
            oscillationDecay: params.oscillationDecay || 0.1
        };

        this.state = {
            bendAngle: 0,
            gripForce: 0,
            cauchyStress: 0,
            greenStrain: 0,
            strainEnergy: 0,
            isContact: false,
            isGripping: false,
            isBuckled: false,
            criticalPressure: 0,
            contactDepth: 0,
            lambda: 1,
            tangentModulus: 0,
            postBucklingDeflection: 0
        };

        this.history = [];
    }

    setMaterialParameters(E) {
        const base_mu = E / (2 * (1 + this.material.nu));
        this.material.C10 = base_mu * 0.5;
        this.material.C20 = base_mu * 0.1;
        this.material.C30 = base_mu * 0.015;
        this.material.D1 = 2 / (3 * E);
        this.contact.contactStiffness = E * 0.003;
    }

    calculateHyperelasticity(P, E) {
        this.setMaterialParameters(E);

        const C10 = this.material.C10;
        const C20 = this.material.C20;
        const C30 = this.material.C30;

        const strainEnergyDensity = (I1) => {
            return C10 * (I1 - 3) + C20 * Math.pow(I1 - 3, 2) + C30 * Math.pow(I1 - 3, 3);
        };

        const dW_dI1 = (I1) => {
            return C10 + 2 * C20 * (I1 - 3) + 3 * C30 * Math.pow(I1 - 3, 2);
        };

        const k_strain = 0.015;
        const lambda = 1 + k_strain * P / Math.sqrt(E + 1);
        const I1 = 3 * lambda * lambda;

        this.state.lambda = lambda;
        this.state.greenStrain = 0.5 * (lambda * lambda - 1);

        const stressTerm = 2 * dW_dI1(I1) * (lambda - 1 / (lambda * lambda * lambda));
        this.state.cauchyStress = Math.max(0, stressTerm);

        this.state.strainEnergy = strainEnergyDensity(I1) *
            this.geometry.fingerLength * this.geometry.fingerWidth;

        const d2W_dI12 = (I1) => 2 * C20 + 6 * C30 * (I1 - 3);
        const dStress_dLambda = 2 * dW_dI1(I1) * (1 + 3 / (lambda * lambda * lambda * lambda)) +
            2 * d2W_dI12(I1) * 2 * lambda * (lambda - 1 / (lambda * lambda * lambda));
        this.state.tangentModulus = E * (1 + dStress_dLambda / 1000);

        return {
            cauchyStress: this.state.cauchyStress,
            greenStrain: this.state.greenStrain,
            strainEnergy: this.state.strainEnergy,
            tangentModulus: this.state.tangentModulus
        };
    }

    calculateBendingAngle(P, E, dt = 1 / 60) {
        this.calculateHyperelasticity(P, E);

        const k = 60;
        const nonlinearFactor = 1 + 0.005 * P;
        let targetAngle = k * nonlinearFactor * P / (E + 20);
        targetAngle = Math.max(0, Math.min(120, targetAngle));

        const smoothFactor = 0.08;
        this.state.bendAngle += (targetAngle - this.state.bendAngle) * smoothFactor;

        return this.state.bendAngle;
    }

    calculateBuckling(P, E, time) {
        const EI_base = E * this.momentOfInertia * 0.001;
        const L = this.geometry.fingerLength;
        const Pcr_euler = (Math.PI * Math.PI * EI_base) / (L * L * this.geometry.fingerWidth);
        const Pcr = Pcr_euler * 40 + 15;
        this.state.criticalPressure = Pcr;

        if (P > Pcr) {
            this.state.isBuckled = true;
            const loadRatio = P / Pcr;
            const excessLoad = P - Pcr;

            const delta_imperfection = this.buckling.imperfectionFactor * L *
                (loadRatio - 1) / (loadRatio);

            const oscillationAmp = Math.sin(time * 0.15) * 5 * (loadRatio - 1);
            const decay = Math.exp(-this.buckling.oscillationDecay * time / 60);

            this.state.postBucklingDeflection = delta_imperfection * decay +
                oscillationAmp * decay * 0.3;

            const postBucklingAngle = (excessLoad * 60) /
                (this.buckling.postBucklingStiffness * E + 1);

            return {
                isBuckled: true,
                criticalPressure: Pcr,
                loadRatio,
                postBucklingAngle,
                postBucklingDeflection: this.state.postBucklingDeflection
            };
        } else {
            this.state.isBuckled = false;
            this.state.postBucklingDeflection *= 0.9;
            return {
                isBuckled: false,
                criticalPressure: Pcr,
                loadRatio: P / Pcr,
                postBucklingAngle: 0,
                postBucklingDeflection: 0
            };
        }
    }

    calculateContact(penetration, relativeVelocity = 0) {
        if (penetration <= 0) {
            this.state.isContact = false;
            this.state.contactDepth = 0;
            return { contactForce: 0, normalForce: 0, frictionForce: 0 };
        }

        this.state.isContact = true;
        this.state.contactDepth = penetration;

        const k = this.contact.contactStiffness;
        const e = this.contact.contactExponent;
        const c = this.contact.dampingCoeff;
        const mu = this.contact.frictionCoeff;

        const normalForce = k * Math.pow(penetration, e) +
            c * Math.max(0, relativeVelocity) * Math.pow(penetration, e / 2);

        const frictionForce = mu * normalForce;
        const contactForce = Math.sqrt(normalForce * normalForce + frictionForce * frictionForce);

        return {
            contactForce,
            normalForce,
            frictionForce
        };
    }

    calculateGripForce(P, E, contactPenetration, fingerCount = 3) {
        const { contactForce, normalForce } = this.calculateContact(contactPenetration);

        if (contactPenetration > 0 && this.state.bendAngle > 20) {
            this.state.isGripping = true;

            const stressContribution = this.state.cauchyStress *
                this.geometry.fingerWidth * 0.01;
            const contactContribution = normalForce * 0.6;

            this.state.gripForce = fingerCount * (stressContribution + contactContribution);
            this.state.gripForce = Math.max(0, Math.min(80, this.state.gripForce));
        } else {
            this.state.isGripping = false;
            this.state.gripForce = 0;
        }

        return this.state.gripForce;
    }

    update(P, E, contactPenetration = 0, time = 0) {
        this.calculateBendingAngle(P, E);
        const bucklingResult = this.calculateBuckling(P, E, time);

        if (bucklingResult.isBuckled) {
            this.state.bendAngle += bucklingResult.postBucklingAngle;
            this.state.bendAngle += bucklingResult.postBucklingDeflection * 0.5;
            this.state.bendAngle = Math.max(0, Math.min(120, this.state.bendAngle));
        }

        this.calculateGripForce(P, E, contactPenetration);

        this.history.push({
            time,
            pressure: P,
            stiffness: E,
            ...this.state
        });

        if (this.history.length > 1000) {
            this.history.shift();
        }

        return { ...this.state, ...bucklingResult };
    }

    getState() {
        return { ...this.state };
    }

    getFullState() {
        return {
            state: { ...this.state },
            geometry: { ...this.geometry },
            material: { ...this.material },
            contact: { ...this.contact },
            buckling: { ...this.buckling }
        };
    }

    loadState(fullState) {
        if (fullState.state) this.state = { ...fullState.state };
        if (fullState.geometry) this.geometry = { ...fullState.geometry };
        if (fullState.material) this.material = { ...fullState.material };
        if (fullState.contact) this.contact = { ...fullState.contact };
        if (fullState.buckling) this.buckling = { ...fullState.buckling };
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = SoftMechanicsModel;
}
