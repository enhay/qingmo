import { createSettings } from '../core/settings.js';

export function createSharedState({ initial, persist, onSaved = () => {} }) {
    const settings = createSettings({
        initial,
        persist,
        onChange(value) {
            state.settings = value;
            onSaved();
        }
    });
    const state = $state({
        notesRevision: 0,
        remarkDrafts: {},
        tasks: [],
        drafts: {},
        transcription: {},
        settings: settings.value,
        insight: { busy: false, phase: 'idle', result: null }
    });
    return {
        getRemarkDraft(id) {
            return state.remarkDrafts[id];
        },
        setRemarkDraft(id, text) {
            state.remarkDrafts[id] = text;
        },
        get notesRevision() {
            return state.notesRevision;
        },
        notesChanged() {
            state.notesRevision++;
        },
        get tasks() {
            return state.tasks;
        },
        setTasks(items) {
            state.tasks = items;
        },
        get drafts() {
            return state.drafts;
        },
        setDraft(id, present) {
            if (id !== 'new') {
                if (present) state.drafts[id] = true;
                else delete state.drafts[id];
            }
        },
        get settings() {
            return state.settings;
        },
        get transcription() {
            return state.transcription;
        },
        setTranscription(key, value) {
            if (value) state.transcription[key] = value;
            else delete state.transcription[key];
        },
        get insight() {
            return state.insight;
        },
        setInsight(value) {
            state.insight = {
                busy: value.busy,
                phase: value.phase,
                result: value.result ? { ...value.result } : null,
                snapshot: value.snapshot,
                error: value.error?.code
            };
        },
        saveSettings: patch => settings.save(patch),
        acknowledgeTranscriptionRetry: () => settings.acknowledgeTranscriptionRetry()
    };
}
