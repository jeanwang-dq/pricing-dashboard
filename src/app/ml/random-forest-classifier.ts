export interface RandomForestOptions {
  nEstimators?: number;
  maxFeatures?: number;
  maxDepth?: number;
  minSamplesSplit?: number;
  seed?: number;
}

interface TreeNode {
  featureIndex?: number;
  threshold?: number;
  left?: TreeNode;
  right?: TreeNode;
  classCounts?: Map<number, number>;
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

function gini(counts: Map<number, number>): number {
  const total = [...counts.values()].reduce((sum, value) => sum + value, 0);
  if (!total) return 0;
  let impurity = 1;
  for (const count of counts.values()) {
    const p = count / total;
    impurity -= p * p;
  }
  return impurity;
}

function majorityClass(counts: Map<number, number>): number {
  let bestClass = 0;
  let bestCount = -1;
  for (const [label, count] of counts) {
    if (count > bestCount) {
      bestCount = count;
      bestClass = label;
    }
  }
  return bestClass;
}

function countLabels(labels: number[]): Map<number, number> {
  const counts = new Map<number, number>();
  for (const label of labels) {
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return counts;
}

function buildTree(
  rows: number[][],
  labels: number[],
  featureIndices: number[],
  depth: number,
  maxDepth: number,
  minSamplesSplit: number,
  rng: () => number,
): TreeNode {
  const classCounts = countLabels(labels);
  const uniqueClasses = classCounts.size;

  if (
    depth >= maxDepth ||
    labels.length < minSamplesSplit ||
    uniqueClasses <= 1
  ) {
    return { classCounts, prediction: majorityClass(classCounts) };
  }

  let bestFeature = -1;
  let bestThreshold = 0;
  let bestGain = 0;
  const parentImpurity = gini(classCounts);

  const sampleFeatures =
    featureIndices.length > 0
      ? featureIndices
      : rows[0].map((_, index) => index);

  for (const featureIndex of sampleFeatures) {
    const values = [...new Set(rows.map((row) => row[featureIndex]))].sort(
      (a, b) => a - b,
    );
    for (let i = 0; i < values.length - 1; i += 1) {
      const threshold = (values[i] + values[i + 1]) / 2;
      const leftLabels: number[] = [];
      const rightLabels: number[] = [];

      for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
        if (rows[rowIndex][featureIndex] <= threshold) {
          leftLabels.push(labels[rowIndex]);
        } else {
          rightLabels.push(labels[rowIndex]);
        }
      }

      if (!leftLabels.length || !rightLabels.length) continue;

      const weighted =
        (leftLabels.length / labels.length) * gini(countLabels(leftLabels)) +
        (rightLabels.length / labels.length) * gini(countLabels(rightLabels));
      const gain = parentImpurity - weighted;

      if (gain > bestGain) {
        bestGain = gain;
        bestFeature = featureIndex;
        bestThreshold = threshold;
      }
    }
  }

  if (bestGain <= 0 || bestFeature < 0) {
    return { classCounts, prediction: majorityClass(classCounts) };
  }

  const leftRows: number[][] = [];
  const leftLabels: number[] = [];
  const rightRows: number[][] = [];
  const rightLabels: number[] = [];

  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    if (rows[rowIndex][bestFeature] <= bestThreshold) {
      leftRows.push(rows[rowIndex]);
      leftLabels.push(labels[rowIndex]);
    } else {
      rightRows.push(rows[rowIndex]);
      rightLabels.push(labels[rowIndex]);
    }
  }

  return {
    featureIndex: bestFeature,
    threshold: bestThreshold,
    left: buildTree(
      leftRows,
      leftLabels,
      featureIndices,
      depth + 1,
      maxDepth,
      minSamplesSplit,
      rng,
    ),
    right: buildTree(
      rightRows,
      rightLabels,
      featureIndices,
      depth + 1,
      maxDepth,
      minSamplesSplit,
      rng,
    ),
  };
}

function predictTree(tree: TreeNode, row: number[]): number {
  let node: TreeNode | undefined = tree;
  while (node) {
    if (node.prediction !== undefined || node.featureIndex === undefined) {
      return node.prediction ?? 0;
    }
    node = row[node.featureIndex] <= (node.threshold ?? 0) ? node.left : node.right;
  }
  return 0;
}

export class RandomForestClassifier {
  private readonly options: Required<RandomForestOptions>;
  private trees: TreeNode[] = [];
  private featureCount = 0;

  constructor(options: RandomForestOptions = {}) {
    this.options = {
      nEstimators: options.nEstimators ?? 100,
      maxFeatures: options.maxFeatures ?? 0.8,
      maxDepth: options.maxDepth ?? 12,
      minSamplesSplit: options.minSamplesSplit ?? 4,
      seed: options.seed ?? 42,
    };
  }

  train(trainingSet: number[][], trainingValues: number[]): void {
    this.featureCount = trainingSet[0]?.length ?? 0;
    this.trees = [];
    const rng = createRng(this.options.seed);
    const featureCount = Math.max(
      1,
      Math.floor(this.featureCount * this.options.maxFeatures),
    );

    for (let treeIndex = 0; treeIndex < this.options.nEstimators; treeIndex += 1) {
      const sampleRows: number[][] = [];
      const sampleLabels: number[] = [];
      for (let i = 0; i < trainingSet.length; i += 1) {
        const pick = Math.floor(rng() * trainingSet.length);
        sampleRows.push(trainingSet[pick]);
        sampleLabels.push(trainingValues[pick]);
      }

      const featureIndices = [...Array(this.featureCount).keys()]
        .sort(() => rng() - 0.5)
        .slice(0, featureCount);

      this.trees.push(
        buildTree(
          sampleRows,
          sampleLabels,
          featureIndices,
          0,
          this.options.maxDepth,
          this.options.minSamplesSplit,
          rng,
        ),
      );
    }
  }

  predict(samples: number[][]): number[] {
    return samples.map((row) => {
      const votes = new Map<number, number>();
      for (const tree of this.trees) {
        const label = predictTree(tree, row);
        votes.set(label, (votes.get(label) ?? 0) + 1);
      }
      return majorityClass(votes);
    });
  }

  predictProba(samples: number[][], classCount: number): number[][] {
    return samples.map((row) => {
      const votes = new Array(classCount).fill(0);
      if (!this.trees.length) return votes;
      for (const tree of this.trees) {
        const label = predictTree(tree, row);
        if (label >= 0 && label < classCount) {
          votes[label] += 1;
        }
      }
      return votes.map((count) => count / this.trees.length);
    });
  }
}
