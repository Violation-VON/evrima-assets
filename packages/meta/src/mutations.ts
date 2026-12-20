import { mutationData } from './generated/mutations.js';
import type { Diet } from './characters.js';

export interface Mutation {
    description: string;
    diet: Diet | 'any';
    exceptional: boolean;
    femaleOnly: boolean;
    requiresUnlock: boolean;
    values: [number, number, number];
}
export const mutations: Record<string, Mutation> = mutationData;
