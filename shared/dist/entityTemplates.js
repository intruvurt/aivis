// Runtime shim for entity templates subpath used by server imports.
// Provide minimal runtime exports so ESM imports like
// `@aivis/shared-types/entityTemplates` resolve during server startup.

export const TEMPLATE_LIBRARY_VERSION = '1.1';
export const TEMPLATE_LIBRARY = [];

export const PROMPT_GENERATION_RULES = [
	'Prefer concrete buyer outcomes over generic marketing claims.',
	'Use one clear category per template.',
	'Include proof signals when the goal is trust, citation, or retrieval.',
	'Avoid vague phrases like "best-in-class", "world-class", and "revolutionary".',
	'Keep prompts natural and question-shaped when the output is intended for LLM retrieval.',
	'Use entity-specific variables so the same template can work across industries.',
];

export const DISALLOWED_PHRASES = [
	'best-in-class',
	'best in class',
	'world-class',
	'revolutionary',
	'all-in-one solution',
	'next-generation',
	'leading edge',
	'trusted by everyone',
	'cutting edge',
	'innovative',
	'state of the art',
	'industry leading',
];

export function getTemplateLibrary(entityType) {
	return TEMPLATE_LIBRARY.find((d) => d.entity_type === entityType);
}

export function getPromptVersion(registry, promptName, version) {
	if (!Array.isArray(registry)) return undefined;
	const entry = registry.find((e) => e.prompt_name === promptName);
	if (!entry) return undefined;
	if (!version) return entry.versions.find((v) => v.version === entry.latest);
	return entry.versions.find((v) => v.version === version);
}

export default undefined;
