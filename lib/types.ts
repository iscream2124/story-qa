export interface SceneImage {
  id: string;
  label: string; // "SC01", "SC02", ...
  imageData: string; // base64 data URL
  fileName: string;
  sceneDesc?: string; // 이 장면에서 일어나는 일
}

export interface AttributeResult {
  attribute: string;
  values: Record<string, string>; // sceneLabel -> observed value
  consistent: boolean;
  flaggedScenes: string[];
  severity: 'PASS' | 'CHECK' | 'FIX';
  detail: string;
}

export interface CharacterAnalysis {
  name: string;
  attributes: AttributeResult[];
}

export interface GeneralIssue {
  severity: 'CHECK' | 'FIX';
  scene: string;
  attribute: string;
  detail: string;
}

export interface ConsistencyResult {
  characters: CharacterAnalysis[];
  generalIssues: GeneralIssue[];
  summary: {
    totalIssues: number;
    fixCount: number;
    checkCount: number;
  };
}
