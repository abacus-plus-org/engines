#include "../include/gauss_seidel_sle_solver.h"

#include <cmath>
#include <assert.h>

atg_scs::GaussSeidelSleSolver::GaussSeidelSleSolver()
    : atg_scs::SleSolver(true)
{
    m_maxIterations = 128;
    m_minDelta = 1E-1;

    m_M.initialize(1, 1);
}

atg_scs::GaussSeidelSleSolver::~GaussSeidelSleSolver() {
    m_M.destroy();
    m_reg.destroy();
}

bool atg_scs::GaussSeidelSleSolver::solve(
        SparseMatrix<3> &J,
        Matrix &W,
        Matrix &right,
        Matrix *previous,
        Matrix *result)
{
    const int n = right.getHeight();
    
    result->resize(1, n);

    if (previous != nullptr && previous->getHeight() == n) {
        result->set(previous);
    }

    J.rightScale(W, &m_reg);
    m_reg.multiplyTranspose(J, &m_M);

    for (int i = 0; i < m_maxIterations; ++i) {
        const double maxDelta = solveIteration(
                m_M,
                right,
                result,
                result);

        if (maxDelta < m_minDelta) {
            return true;
        }
    }

    return false;
}

bool atg_scs::GaussSeidelSleSolver::solveWithLimits(
    SparseMatrix<3> &J,
    Matrix &W,
    Matrix &right,
    Matrix &limits,
    Matrix *result,
    Matrix *previous)
{
    const int n = right.getHeight();
    if (result->getHeight() != n) {
        result->initialize(1, n);
    }

    if (previous != nullptr && previous->getHeight() == n) {
        result->set(previous);
    }

    // engine-sim-web: the same Gauss-Seidel iteration, without building J * W * J^T.
    // Each row only touches two bodies, so the sums over all the other rows are kept
    // as one running total per body: m_motion = W * J^T * lambda.
    const int bodies = J.getWidth() / 3;
    m_rows.resize(n);
    m_motion.assign((size_t)(bodies + 1) * 3, 0.0); // the last one stands for "no body"

    for (int i = 0; i < n; ++i) {
        Row &row = m_rows[i];
        const double lambda = result->get(0, i);
        double diagonal = 0.0;
        for (int k = 0; k < 2; ++k) {
            const uint8_t block = J.getBlock(i, k);
            const bool empty = block == 0xFF;
            const int body = (empty ? bodies : block) * 3;
            row.body[k] = body;
            for (int m = 0; m < 3; ++m) {
                const double v = empty ? 0.0 : J.get(i, k, m);
                const double wv = empty ? 0.0 : W.get(0, body + m) * v;
                row.J[k * 3 + m] = v;
                row.WJ[k * 3 + m] = wv;
                diagonal += v * wv;
                m_motion[body + m] += wv * lambda;
            }
        }

        row.invDiagonal = 1 / diagonal;
        row.right = right.get(0, i);
        row.min = limits.get(0, i);
        row.max = limits.get(1, i);
        row.lambda = lambda;
    }

    bool converged = false;
    for (int iteration = 0; iteration < m_maxIterations && !converged; ++iteration) {
        double maxDifference = 0.0;
        for (Row &row : m_rows) {
            double *a = &m_motion[row.body[0]];
            double *b = &m_motion[row.body[1]];
            const double *J_i = row.J;
            const double sum =
                J_i[0] * a[0] + J_i[1] * a[1] + J_i[2] * a[2]
                + J_i[3] * b[0] + J_i[4] * b[1] + J_i[5] * b[2];

            const double next = row.lambda + row.invDiagonal * (row.right - sum);
            const double x = std::fmax(row.min, std::fmin(row.max, next));
            const double change = x - row.lambda;

            const double delta = std::abs(change) / std::fmax(1E-3, std::abs(row.lambda));
            maxDifference = (delta > maxDifference) ? delta : maxDifference;

            const double *WJ_i = row.WJ;
            a[0] += WJ_i[0] * change;
            a[1] += WJ_i[1] * change;
            a[2] += WJ_i[2] * change;
            b[0] += WJ_i[3] * change;
            b[1] += WJ_i[4] * change;
            b[2] += WJ_i[5] * change;
            row.lambda = x;
        }

        converged = maxDifference < m_minDelta;
    }

    for (int i = 0; i < n; ++i) {
        result->set(0, i, m_rows[i].lambda);
    }

    return converged;
}

double atg_scs::GaussSeidelSleSolver::solveIteration(
        Matrix &left,
        Matrix &right,
        Matrix *k_next,
        Matrix *k)
{
    double maxDifference = 0.0;
    const int n = k->getHeight();

    for (int i = 0; i < n; ++i) {
        double s0 = 0.0, s1 = 0.0;
        for (int j = 0; j < i; ++j) {
            s0 += left.get(j, i) * k_next->get(0, j);
        }

        for (int j = i + 1; j < n; ++j) {
            s1 += left.get(j, i) * k->get(0, j);
        }

        const double k_next_i =
            (1 / left.get(i, i)) * (right.get(0, i) - s0 - s1);

        const double min_k = std::fmax(1E-3, k->get(0, i));
        const double delta = (std::abs(k_next_i) - min_k) / min_k;
        maxDifference = (delta > maxDifference)
            ? delta
            : maxDifference;

        k_next->set(0, i, k_next_i);
    }

    return maxDifference;
}

double atg_scs::GaussSeidelSleSolver::solveIteration(
        Matrix &left,
        Matrix &right,
        Matrix &limits,
        Matrix *k_next,
        Matrix *k)
{
    double maxDifference = 0.0;
    const int n = k->getHeight();

    for (int i = 0; i < n; ++i) {
        double s0 = 0.0, s1 = 0.0;
        for (int j = 0; j < i; ++j) {
            s0 += left.get(j, i) * k_next->get(0, j);
        }

        for (int j = i + 1; j < n; ++j) {
            s1 += left.get(j, i) * k->get(0, j);
        }

        const double k_next_i =
            (1 / left.get(i, i)) * (right.get(0, i) - s0 - s1);

        const double limitMin = limits.get(0, i);
        const double limitMax = limits.get(1, i);
        const double x = std::fmax(limitMin, std::fmin(limitMax, k_next_i));

        const double min_k = std::fmax(1E-3, std::abs(k->get(0, i)));
        const double delta = std::abs(x - k->get(0, i)) / min_k;
        maxDifference = (delta > maxDifference)
            ? delta
            : maxDifference;

        k_next->set(0, i, x);
    }

    return maxDifference;
}
