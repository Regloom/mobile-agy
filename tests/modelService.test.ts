import { describe, it, expect, vi } from 'vitest';
import {
    parseAgyModelsOutput,
    ModelService,
    FALLBACK_MODELS,
    DEFAULT_MODEL_ID,
} from '../src/services/modelService';
import { buildModelKeyboard } from '../src/bot/keyboards';

describe('parseAgyModelsOutput', () => {
    it('parses real agy models output including spinner carriage returns and ANSI codes', () => {
        const raw = [
            '\r⠋ Fetching available models...\r⠙ Fetching available models...\rgemini-4-neon-high             Gemini 4 Neon (High)',
            '\x1b[32mgemini-4-neon-medium\x1b[0m           Gemini 4 Neon (Medium)',
            'gemini-pro-orchestrator-neon   Orchestrator (Neon)',
            'claude-sonnet-5-5-high         Claude Sonnet 5.5 (High)',
            '',
            'not-a-model-line',
        ].join('\n');

        const parsed = parseAgyModelsOutput(raw);
        expect(parsed).toEqual([
            { id: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)' },
            { id: 'gemini-4-neon-medium', label: 'Gemini 4 Neon (Medium)' },
            { id: 'gemini-pro-orchestrator-neon', label: 'Orchestrator (Neon)' },
            { id: 'claude-sonnet-5-5-high', label: 'Claude Sonnet 5.5 (High)' },
        ]);
    });

    it('deduplicates model IDs while preserving order', () => {
        const raw = [
            'gemini-4-neon-medium           Gemini 4 Neon (Medium)',
            'gemini-4-neon-medium           Gemini 4 Neon (Medium Duplicate)',
            'gemini-4-hydrogen-medium       Gemini 4 Hydrogen (Medium)',
        ].join('\n');

        expect(parseAgyModelsOutput(raw)).toEqual([
            { id: 'gemini-4-neon-medium', label: 'Gemini 4 Neon (Medium)' },
            { id: 'gemini-4-hydrogen-medium', label: 'Gemini 4 Hydrogen (Medium)' },
        ]);
    });

    it('returns empty array for empty or non-matching output', () => {
        expect(parseAgyModelsOutput('')).toEqual([]);
        expect(parseAgyModelsOutput('Error: not logged in\n')).toEqual([]);
    });
});

describe('ModelService', () => {
    it('loads models from CLI and serves subsequent calls from cache', async () => {
        const fetcher = vi.fn().mockResolvedValue(
            'gemini-4-neon-medium           Gemini 4 Neon (Medium)\n' +
            'claude-opus-5-5-high           Claude Opus 5.5 (High)\n'
        );

        const service = new ModelService(60_000, fetcher);

        const first = await service.getModels();
        expect(first.source).toBe('cli');
        expect(first.models).toHaveLength(2);
        expect(fetcher).toHaveBeenCalledTimes(1);

        const second = await service.getModels();
        expect(second.source).toBe('cache');
        expect(second.models).toHaveLength(2);
        expect(fetcher).toHaveBeenCalledTimes(1);

        const refreshed = await service.getModels(true);
        expect(refreshed.source).toBe('cli');
        expect(fetcher).toHaveBeenCalledTimes(2);
    });

    it('falls back to FALLBACK_MODELS when CLI fails and cache is empty', async () => {
        const fetcher = vi.fn().mockRejectedValue(new Error('agy not found'));
        const service = new ModelService(60_000, fetcher);

        const result = await service.getModels();
        expect(result.source).toBe('fallback');
        expect(result.models).toEqual(FALLBACK_MODELS);
        expect(FALLBACK_MODELS.some((m) => m.id === DEFAULT_MODEL_ID)).toBe(true);
    });

    it('keeps previous cached models when a forced refresh fails', async () => {
        const fetcher = vi
            .fn()
            .mockResolvedValueOnce('gemini-4-neon-medium           Gemini 4 Neon (Medium)\n')
            .mockRejectedValueOnce(new Error('network down'));

        const service = new ModelService(60_000, fetcher);

        const first = await service.getModels();
        expect(first.source).toBe('cli');

        const second = await service.getModels(true);
        expect(second.source).toBe('cache');
        expect(second.models).toEqual([{ id: 'gemini-4-neon-medium', label: 'Gemini 4 Neon (Medium)' }]);
    });

    it('deduplicates concurrent fetches', async () => {
        let resolveFetch!: (val: string) => void;
        const fetcher = vi.fn().mockImplementation(
            () => new Promise<string>((resolve) => { resolveFetch = resolve; })
        );

        const service = new ModelService(60_000, fetcher);
        const p1 = service.getModels();
        const p2 = service.getModels();

        resolveFetch('gemini-4-neon-medium           Gemini 4 Neon (Medium)\n');
        const [r1, r2] = await Promise.all([p1, p2]);

        expect(fetcher).toHaveBeenCalledTimes(1);
        expect(r1.models).toEqual(r2.models);
    });
});

describe('buildModelKeyboard', () => {
    it('marks active model and appends refresh button', () => {
        const kb = buildModelKeyboard('gemini-4-neon-medium', [
            { id: 'gemini-4-neon-medium', label: 'Gemini 4 Neon (Medium)' },
            { id: 'gemini-4-hydrogen-medium', label: 'Gemini 4 Hydrogen (Medium)' },
        ]);

        const rows = kb.inline_keyboard;
        expect(rows).toHaveLength(3);
        expect(rows[0][0].text).toBe('✓ Gemini 4 Neon (Medium)');
        expect((rows[0][0] as any).callback_data).toBe('set_model:gemini-4-neon-medium');
        expect(rows[1][0].text).toBe('Gemini 4 Hydrogen (Medium)');
        expect(rows[2][0].text).toBe('🔄 Refresh Models');
        expect((rows[2][0] as any).callback_data).toBe('refresh_models');
    });
});
