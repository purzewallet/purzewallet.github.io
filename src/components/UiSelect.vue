<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { createFocusTrap, type FocusTrap } from 'focus-trap';

type SelectOption = {
  value: string;
  label: string;
};

const props = defineProps<{
  modelValue: string;
  options: SelectOption[];
  placeholder?: string;
  id?: string;
}>();

const emit = defineEmits<{
  (event: 'update:modelValue', value: string): void;
}>();

const isOpen = ref(false);
const root = ref<HTMLElement | null>(null);
const menuEl = ref<HTMLElement | null>(null);
const menuPlacement = ref<'down' | 'up'>('down');

// Inside a sheet, a dropdown gets clipped by the sheet's scroll area. There the options open as
// their own picker over the whole screen instead.
const pickerHost = ref<HTMLElement | null>(null);
const pickerEl = ref<HTMLElement | null>(null);
const query = ref('');
const SEARCH_FROM = 9;
let pickerTrap: FocusTrap | null = null;

const filteredOptions = computed(() => {
  const needle = query.value.trim().toLowerCase();
  return needle ? props.options.filter((opt) => opt.label.toLowerCase().includes(needle)) : props.options;
});

const pickerTitle = ref('');

function closeMenu() {
  isOpen.value = false;
}

const selectedLabel = computed(() => {
  return props.options.find((opt) => opt.value === props.modelValue)?.label ?? props.placeholder ?? 'Select';
});

function toggleOpen() {
  if (!isOpen.value) {
    query.value = '';
    pickerHost.value = root.value?.closest<HTMLElement>('.sheet-overlay') ?? null;
    const id = props.id;
    const label = id ? pickerHost.value?.querySelector(`label[for="${id}"]`)?.textContent?.trim() : '';
    pickerTitle.value = label || 'Select';
  }
  isOpen.value = !isOpen.value;
}

function updateMenuPlacement() {
  if (!root.value || !menuEl.value) return;
  const rect = root.value.getBoundingClientRect();
  const viewportHeight = window.innerHeight;
  const menuHeight = Math.min(menuEl.value.scrollHeight, 280);
  const spaceBelow = viewportHeight - rect.bottom;
  const spaceAbove = rect.top;
  const needsFlip = spaceBelow < menuHeight + 12 && spaceAbove > spaceBelow;
  menuPlacement.value = needsFlip ? 'up' : 'down';
}

function choose(value: string) {
  emit('update:modelValue', value);
  isOpen.value = false;
}

function onDocumentClick(event: MouseEvent) {
  if (!root.value) return;
  const target = event.target as Node;
  if (!root.value.contains(target) && !pickerEl.value?.contains(target)) {
    isOpen.value = false;
  }
}

function onDocumentKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && isOpen.value) {
    // Close only the list, not the sheet underneath.
    event.stopPropagation();
    closeMenu();
  }
}

function onWindowReposition() {
  if (!isOpen.value) return;
  updateMenuPlacement();
}

document.addEventListener('click', onDocumentClick);
document.addEventListener('keydown', onDocumentKeydown, true);
window.addEventListener('resize', onWindowReposition);
window.addEventListener('scroll', onWindowReposition, true);

function releasePickerTrap() {
  pickerTrap?.deactivate({ returnFocus: false });
  pickerTrap = null;
}

watch(isOpen, async (open) => {
  if (!open) {
    menuPlacement.value = 'down';
    releasePickerTrap();
    return;
  }
  await nextTick();
  const picker = pickerEl.value;
  if (!picker) {
    updateMenuPlacement();
    return;
  }
  picker.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
  try {
    pickerTrap = createFocusTrap(picker, {
      initialFocus: picker,
      fallbackFocus: picker,
      escapeDeactivates: false,
      allowOutsideClick: true,
      returnFocusOnDeactivate: true,
      preventScroll: true,
    });
    pickerTrap.activate();
  } catch {
    pickerTrap = null;
  }
});

onBeforeUnmount(() => {
  document.removeEventListener('click', onDocumentClick);
  document.removeEventListener('keydown', onDocumentKeydown, true);
  releasePickerTrap();
  window.removeEventListener('resize', onWindowReposition);
  window.removeEventListener('scroll', onWindowReposition, true);
});
</script>

<template>
  <div ref="root" class="ui-select" :class="{ 'is-open': isOpen }">
    <button
      :id="id"
      type="button"
      class="ui-select-trigger"
      :aria-expanded="isOpen"
      aria-haspopup="true"
      @click="toggleOpen"
    >
      <span class="ui-select-value">{{ selectedLabel }}</span>
      <span class="ui-select-caret" aria-hidden="true">▾</span>
    </button>
    <Teleport v-if="isOpen && pickerHost" :to="pickerHost">
      <div class="ui-picker-backdrop" @click.self.stop="closeMenu">
        <div ref="pickerEl" class="ui-picker" role="dialog" aria-modal="true" :aria-label="pickerTitle" tabindex="-1">
          <div class="ui-picker-head">
            <strong>{{ pickerTitle }}</strong>
            <button type="button" class="ui-picker-close" aria-label="Close list" @click="closeMenu">✕</button>
          </div>
          <input
            v-if="options.length >= SEARCH_FROM"
            v-model="query"
            class="ui-picker-search"
            type="search"
            placeholder="Search"
            aria-label="Search options"
            autocomplete="off"
          />
          <div class="ui-picker-list">
            <button
              v-for="opt in filteredOptions"
              :key="opt.value"
              type="button"
              class="ui-picker-option"
              :class="{ 'is-active': opt.value === modelValue }"
              :aria-pressed="opt.value === modelValue"
              @click="choose(opt.value)"
            >
              <span>{{ opt.label }}</span>
              <span v-if="opt.value === modelValue" aria-hidden="true">✓</span>
            </button>
            <p v-if="filteredOptions.length === 0" class="ui-picker-empty">No matches</p>
          </div>
        </div>
      </div>
    </Teleport>
    <div
      v-else-if="isOpen"
      ref="menuEl"
      class="ui-select-menu"
      :class="{ 'is-up': menuPlacement === 'up' }"
    >
      <button
        v-for="opt in options"
        :key="opt.value"
        type="button"
        class="ui-select-option"
        :class="{ 'is-active': opt.value === modelValue }"
        @click="choose(opt.value)"
      >
        {{ opt.label }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.ui-select {
  position: relative;
  width: 100%;
  z-index: 1;
}

.ui-select.is-open {
  z-index: 120;
}

.ui-select-trigger {
  width: 100%;
  min-height: 40px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--field-bg);
  color: var(--text);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
  font: inherit;
  font-size: 14px;
  line-height: 1.2;
  text-align: left;
  cursor: pointer;
}

.ui-select-trigger:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.ui-select-value {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ui-select.compact-select .ui-select-trigger {
  min-height: 36px;
  padding: 4px 10px;
  font-size: 13px;
}

.ui-select-caret {
  color: var(--accent);
  font-size: 12px;
}

.ui-select-menu {
  position: absolute;
  left: 0;
  right: 0;
  top: calc(100% + 6px);
  max-height: 280px;
  overflow-y: auto;
  z-index: 240;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--sheet-bg);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  box-shadow: 0 16px 34px rgba(0, 0, 0, 0.5);
  padding: 6px;
}

.ui-select-menu.is-up {
  top: auto;
  bottom: calc(100% + 6px);
}

.ui-select-option {
  width: 100%;
  min-height: 36px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--text);
  text-align: left;
  padding: 6px 10px;
  font: inherit;
  font-size: 14px;
  cursor: pointer;
}

.ui-select-option:hover,
.ui-select-option.is-active {
  background: var(--accent-soft);
}

.ui-select.compact-select .ui-select-option {
  min-height: 32px;
  font-size: 13px;
}

.ui-picker-backdrop {
  position: absolute;
  inset: 0;
  z-index: 300;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: var(--overlay);
}

.ui-picker {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: min(100%, 460px);
  max-height: 88%;
  padding: 12px 12px calc(12px + env(safe-area-inset-bottom));
  border: 1px solid var(--border);
  border-radius: 20px 20px 0 0;
  background: var(--sheet-bg);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  outline: none;
}

.ui-picker-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-left: 6px;
  font-size: 16px;
}

.ui-picker-close {
  width: 44px;
  height: 44px;
  border: 0;
  border-radius: 50%;
  background: var(--surface-hover);
  color: var(--text);
  cursor: pointer;
}

.ui-picker-search {
  flex: 0 0 auto;
  width: 100%;
  min-height: 44px;
  padding: 8px 12px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--field-bg);
  color: var(--text);
  font: inherit;
  font-size: 16px;
}

.ui-picker-list {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.ui-picker-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  min-height: 52px;
  padding: 10px 12px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--text);
  text-align: left;
  font: inherit;
  font-size: 16px;
  overflow-wrap: anywhere;
  cursor: pointer;
}

.ui-picker-option:hover,
.ui-picker-option.is-active {
  background: var(--accent-soft);
}

.ui-picker-empty {
  margin: 0;
  padding: 16px 12px;
  color: var(--text-muted);
}
</style>
