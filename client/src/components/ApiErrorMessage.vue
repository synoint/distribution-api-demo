<script setup>
import { computed } from 'vue';
import { explainApiError } from '@/api/errors';
import JsonPreview from '@/components/JsonPreview.vue';

/**
 * Shows an API error in plain words (see api/errors.js), with the raw
 * response one click away so readers still see exactly what the API said.
 */
const props = defineProps({
  error: { type: Object, default: null },
  // {panelId: name} — lets panel errors name panels instead of listing ids
  panelNames: { type: Object, default: () => ({}) },
});

const explained = computed(() => (props.error ? explainApiError(props.error, { panelNames: props.panelNames }) : null));
</script>

<template>
  <div v-if="explained" class="api-error" role="alert">
    <p v-if="explained.title" class="title">{{ explained.title }}</p>
    <p class="message">{{ explained.message }}</p>
    <p v-if="explained.hint" class="hint">{{ explained.hint }}</p>
    <p v-if="explained.title" class="raw muted">
      API answered <code>{{ explained.status }}</code>: {{ explained.detail }}
    </p>
    <JsonPreview v-if="error.problem" title="Error response" :value="error.problem" />
  </div>
</template>

<style scoped>
.api-error {
  border: 1px solid var(--danger);
  background: var(--danger-soft);
  border-radius: var(--radius);
  padding: 0.6rem 0.9rem;
  margin: 0.6rem 0;
}
.title { font-weight: 600; color: var(--danger); margin: 0 0 0.2rem; }
.message { margin: 0; color: var(--danger); }
.hint { margin: 0.3rem 0 0; color: var(--text); }
.raw { font-size: 0.8rem; margin-top: 0.4rem; }
</style>
