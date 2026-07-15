export interface RandomForestRegressorOptions {
  nEstimators?: number;
  maxFeatures?: number;
  maxDepth?: number;
  minSamplesSplit?: number;
  seed?: number;
}

interface RegressorTreeNode {
  featureIndex?: number;
  threshold?: number;
  left?: RegressorTreeNode;
  right?: RegressorTreeNode;
  prediction?: number;
}

function createRng(seed: number) {
  let state = seed % 2_147_483_647;
  if (state <= 0) state += 2_147_483_646;
  return () => {
    state = (state * 16_807) % 2_147_483_647;
    return (state - 1) / 2_147_483_646;
  };
}

function mean(values: number[]): number {
  if (!values.length) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function mse(values: number[]): number {
  if (!values.length) return 0;
  const avg = mean(values);
  return values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / values.length;
}

function buildRegressorTree(
  rows: number[][],
  targets: number[],
  featureIndices: number[],
  depth: number,
  maxDepth: number,
  minSamplesSplit: number,
): RegressorTreeNode {
  const nodeMean = mean(targets);

  if (depth >= maxDepth || targets.length < minSamplesSplit) {
    return { prediction: nodeMean };
  }

  const uniqueTargets = new Set(targets.map((value) => Math.round(value * 100)));
  if (uniqueTargets.size <= 1) {
    return { prediction: nodeMean };
  }

  let bestFeature = -1;
  let bestThreshold = 0;
  let bestGain = 0;
  const parentMse = mse(targets);
  const sampleFeatures =
    featureIndices.length > 0 ? featureIndices : rows[0].map((_, index) => index);

  for (const featureIndex of sampleFeatures) {
    const values = [...new Set(rows.map((row) => row[featureIndex]))].sort((a, b) => a - b);
    for (let i = 0; i < values.length - 1; i += 1) {
      const threshold = (values[i] + values[i + 1]) / 2;
      const leftTargets: number[] = [];
      const rightTargets: number[] = [];

      for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
        if (rows[rowIndex][featureIndex] <= threshold) {
          leftTargets.push(targets[rowIndex]);
        } else {
          rightTargets.push(targets[rowIndex]);
        }
      }

      if (!leftTargets.length || !rightTargets.length) continue;

      const weighted =
        (leftTargets.length / targets.length) * mse(leftTargets) +
        (rightTargets.length / targets.length) * mse(rightTargets);
      const gain = parentMse - weighted;

      if (gain > bestGain) {
        bestGain = gain;
        bestFeature = featureIndex;
        bestThreshold = threshold;
      }
    }
  }

  if (bestGain <= 0 || bestFeature < 0) {
    return { prediction: nodeMean };
  }

  const leftRows: number[][] = [];
  const leftTargets: number[] = [];
  const rightRows: number[][] = [];
  const rightTargets: number[] = [];

  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    if (rows[rowIndex][bestFeature] <= bestThreshold) {
      leftRows.push(rows[rowIndex]);
      leftTargets.push(targets[rowIndex]);
    } else {
      rightRows.push(rows[rowIndex]);
      rightTargets.push(targets[rowIndex]);
    }
  }

  return {
    featureIndex: bestFeature,
    threshold: bestThreshold,
    left: buildRegressorTree(
      leftRows,
      leftTargets,
      featureIndices,
      depth + 1,
      maxDepth,
      minSamplesSplit,
    ),
    right: buildRegressorTree(
      rightRows,
      rightTargets,
      featureIndices,
      depth + 1,
      maxDepth,
      minSamplesSplit,
    ),
  };
}

function predictRegressorTree(tree: RegressorTreeNode, row: number[]): number {
  let node: RegressorTreeNode | undefined = tree;
  while (node) {
    if (node.prediction !== undefined || node.featureIndex === undefined) {
      return node.prediction ?? 0;
    }
    node = row[node.featureIndex] <= (node.threshold ?? 0) ? node.left : node.right;
  }
  return 0;
}

export class RandomForestRegressor {
  private readonly options: Required<RandomForestRegressorOptions>;
  private trees: RegressorTreeNode[] = [];
  private featureCount = 0;

  constructor(options: RandomForestRegressorOptions = {}) {
    this.options = {
      nEstimators: options.nEstimators ?? 80,
      maxFeatures: options.maxFeatures ?? 0.8,
      maxDepth: options.maxDepth ?? 10,
      minSamplesSplit: options.minSamplesSplit ?? 6,
      seed: options.seed ?? 42,
    };
  }

  train(trainingSet: number[][], trainingTargets: number[]): void {
    if (!trainingSet.length) {
      this.trees = [];
      this.featureCount = 0;
      return;
    }

    this.featureCount = trainingSet[0]?.length ?? 0;
    this.trees = [];
    const rng = createRng(this.options.seed);
    const featureCount = Math.max(
      1,
      Math.floor(this.featureCount * this.options.maxFeatures),
    );

    for (let treeIndex = 0; treeIndex < this.options.nEstimators; treeIndex += 1) {
      const sampleRows: number[][] = [];
      const sampleTargets: number[] = [];
      for (let i = 0; i < trainingSet.length; i += 1) {
        const pick = Math.floor(rng() * trainingSet.length);
        sampleRows.push(trainingSet[pick]);
        sampleTargets.push(trainingTargets[pick]);
      }

      const featureIndices = [...Array(this.featureCount).keys()]
        .sort(() => rng() - 0.5)
        .slice(0, featureCount);

      this.trees.push(
        buildRegressorTree(
          sampleRows,
          sampleTargets,
          featureIndices,
          0,
          this.options.maxDepth,
          this.options.minSamplesSplit,
        ),
      );
    }
  }

  predict(samples: number[][]): number[] {
    return samples.map((row) => {
      if (!this.trees.length) return 0;
      const predictions = this.trees.map((tree) => predictRegressorTree(tree, row));
      return mean(predictions);
    });
  }

  getTrainMse(trainingSet: number[][], trainingTargets: number[]): number {
    const predictions = this.predict(trainingSet);
    const errors = predictions.map((value, index) => (value - trainingTargets[index]) ** 2);
    return mean(errors);
  }
}
