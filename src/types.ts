export interface Status {
  product: string;
  version: string;
  providers: Record<string, { configured: boolean; model: string }>;
  genres: { id: string; label: string }[];
  styles: string[];
  qualityProfiles: string[];
  implementedTools: string[];
  plannedTools: string[];
  execution: Record<string, string>;
}

export interface Candidate { id: string; label: string; score: number; matchedKeywords: string[] }

export interface Analysis {
  title: string;
  genreCandidates: Candidate[];
  suggestedGenre: string;
  suggestedStyle: string;
  styleDetectedFromText: boolean;
  warnings: string[];
}

export interface Plan {
  title: string;
  pitch: string;
  genre: { id: string; label: string; summary: string };
  style: { id: string; label: string; palette: string[]; lighting: string; materials: string; shading: string; cameraNotes: string; postProcessing: string[] };
  quality: { id: string; description: string; textureMaxSize: number; lodLevels: number; vramBudgetMB: number; drawCallBudget: number; shadows: boolean };
  coreLoop: string;
  pillars: string[];
  systems: string[];
  scenes: { name: string; purpose: string; status: string }[];
  assets: { type: string; description: string; status: string }[];
  milestones: string[];
  risks: string[];
  generatedBy: string;
  aiRefinement: { requested: boolean; status: string; provider?: string; errors?: string[] };
}

export interface ProjectResult {
  status: 'completed';
  title: string;
  slug: string;
  generatedBy: string;
  files: { path: string; bytes: number; sha256: string }[];
  verification: { structural: string; godotEditor: string };
  zipFilename: string;
  zip_bytes: number;
  zip_base64: string;
}

export interface ToolInfo { name: string; description: string; inputSchema: unknown; annotations?: Record<string, unknown> }
