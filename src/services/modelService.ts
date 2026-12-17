import { execFile } from 'child_process';
import { promisify } from 'util';
import { logger } from '../utils/logger';

const execFileAsync = promisify(execFile);

export interface ModelOption {
    id: string;
    label: string;
}

export const DEFAULT_MODEL_ID = 'gemini-4-neon-medium';

export const FALLBACK_MODELS: ModelOption[] = [
    { id: 'gemini-4-neon-xhigh', label: 'Gemini 4 Neon (XHigh)' },
    { id: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)' },
    { id: 'gemini-4-neon-medium', label: 'Gemini 4 Neon (Medium)' },
    { id: 'gemini-4-neon-low', label: 'Gemini 4 Neon (Low)' },
    { id: 'gemini-4-carbon-high', label: 'Gemini 4 Carbon (High)' },
    { id: 'gemini-4-carbon-medium', label: 'Gemini 4 Carbon (Medium)' },
    { id: 'gemini-4-carbon-low', label: 'Gemini 4 Carbon (Low)' },
    { id: 'gemini-4-hydrogen-xhigh', label: 'Gemini 4 Hydrogen (XHigh)' },
    { id: 'gemini-4-hydrogen-high', label: 'Gemini 4 Hydrogen (High)' },
    { id: 'gemini-4-hydrogen-medium', label: 'Gemini 4 Hydrogen (Medium)' },
    { id: 'gemini-4-hydrogen-low', label: 'Gemini 4 Hydrogen (Low)' },
    { id: 'gemini-pro-orchestrator-neon', label: 'Orchestrator (Neon)' },
    { id: 'gemini-pro-orchestrator', label: 'Orchestrator (Carbon)' },
    { id: 'claude-opus-5-5-high', label: 'Claude Opus 5.5 (High)' },
    { id: 'claude-opus-5-5-medium', label: 'Claude Opus 5.5 (Medium)' },
    { id: 'claude-sonnet-5-5-high', label: 'Claude Sonnet 5.5 (High)' },
    { id: 'claude-sonnet-5-5-medium', label: 'Claude Sonnet 5.5 (Medium)' },
];

const ANSI_REGEX = /\x1b\[[0-9;?]*[a-zA-Z]/g;
const MODEL_LINE_REGEX = /^([a-z0-9][a-z0-9._-]*)(?:\t+|\s{2,})(.+)$/i;

export function parseAgyModelsOutput(rawOutput: string): ModelOption[] {
    const models: ModelOption[] = [];
    const seen = new Set<string>();

    for (const rawLine of rawOutput.split('\n')) {
        // Spinner frames use carriage returns (\r) on the same line before the first model row
        const afterCr = rawLine.includes('\r') ? rawLine.slice(rawLine.lastIndexOf('\r') + 1) : rawLine;
        const cleaned = afterCr.replace(ANSI_REGEX, '').trim();
        if (!cleaned) continue;

        const match = cleaned.match(MODEL_LINE_REGEX);
        if (!match) continue;

        const id = match[1].trim();
        const label = match[2].trim();
        if (!id || !label || seen.has(id)) continue;

        seen.add(id);
        models.push({ id, label });
    }

    return models;
}

export interface ModelListResult {
    models: ModelOption[];
    source: 'cli' | 'cache' | 'fallback';
}

export type ModelsFetcher = () => Promise<string>;

async function defaultFetchAgyModels(): Promise<string> {
    const { stdout } = await execFileAsync('agy', ['models'], {
        timeout: 15_000,
        maxBuffer: 1024 * 1024,
        env: { ...process.env, NO_COLOR: '1' },
    });
    return stdout;
}

export class ModelService {
    private cachedModels: ModelOption[] | null = null;
    private cachedAt = 0;
    private inFlight: Promise<ModelListResult> | null = null;

    constructor(
        private readonly cacheTtlMs: number = 15 * 60 * 1000,
        private readonly fetcher: ModelsFetcher = defaultFetchAgyModels
    ) {}

    public async getModels(forceRefresh: boolean = false): Promise<ModelListResult> {
        const now = Date.now();
        if (!forceRefresh && this.cachedModels && now - this.cachedAt < this.cacheTtlMs) {
            return { models: this.cachedModels, source: 'cache' };
        }

        if (this.inFlight) {
            return this.inFlight;
        }

        this.inFlight = this.fetchAndUpdate().finally(() => {
            this.inFlight = null;
        });

        return this.inFlight;
    }

    private async fetchAndUpdate(): Promise<ModelListResult> {
        try {
            const output = await this.fetcher();
            const parsed = parseAgyModelsOutput(output);
            if (parsed.length > 0) {
                this.cachedModels = parsed;
                this.cachedAt = Date.now();
                logger.info(`[Models] Loaded ${parsed.length} models from agy CLI`);
                return { models: parsed, source: 'cli' };
            }
            logger.warn('[Models] agy models returned no parseable entries; using fallback');
        } catch (err: any) {
            logger.warn('[Models] Failed to fetch models from agy CLI:', err?.message || err);
        }

        if (this.cachedModels && this.cachedModels.length > 0) {
            return { models: this.cachedModels, source: 'cache' };
        }

        return { models: FALLBACK_MODELS, source: 'fallback' };
    }
}
