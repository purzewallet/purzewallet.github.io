import { computed, type CSSProperties, type Ref } from 'vue';
import { useVirtualizer } from '@tanstack/vue-virtual';

export type WindowedRow<T> = { item: T; index: number };

/**
 * Renders only the rows near the viewport once a list gets long. Short lists render in full, exactly
 * as before, so nothing changes until the list is big enough to matter. The look is untouched: rows
 * keep their own markup and styles; a spacer (padding on the list) stands in for the rows left out.
 *
 * Usage: put `ref` on the scrolling element (it must be position: relative) and on the list element,
 * spread `windowed(rows)` in v-for, and bind `:data-index="index"` and `:ref="measure"` on each row.
 */
export function useWindowedList(options: {
  count: Ref<number>;
  scrollEl: Ref<HTMLElement | null>;
  listEl: Ref<HTMLElement | null>;
  /** Typical row height in px; rows are measured once they render. */
  estimateSize: number;
  /** Space between rows in px (the list's CSS gap). */
  gap: number;
  /** Lists up to this many rows are never windowed. */
  threshold: number;
}) {
  const enabled = computed(() => options.count.value > options.threshold);

  const virtualizer = useVirtualizer(
    computed(() => {
      // Read both refs here so the virtualizer re-attaches when the sheet opens.
      const scrollEl = options.scrollEl.value;
      const scrollMargin = options.listEl.value?.offsetTop ?? 0;
      return {
        count: enabled.value ? options.count.value : 0,
        getScrollElement: () => scrollEl,
        estimateSize: () => options.estimateSize,
        gap: options.gap,
        overscan: 8,
        scrollMargin,
      };
    }),
  );

  const virtualItems = computed(() => (enabled.value ? virtualizer.value.getVirtualItems() : []));

  const style = computed<CSSProperties>(() => {
    const items = virtualItems.value;
    if (!enabled.value || items.length === 0) return {};
    const margin = virtualizer.value.options.scrollMargin;
    const top = items[0].start - margin;
    const bottom = virtualizer.value.getTotalSize() - (items[items.length - 1].end - margin);
    return { paddingTop: `${Math.max(0, top)}px`, paddingBottom: `${Math.max(0, bottom)}px` };
  });

  function windowed<T>(rows: readonly T[]): Array<WindowedRow<T>> {
    if (!enabled.value) return rows.map((item, index) => ({ item, index }));
    return virtualItems.value.flatMap((virtualItem) => (rows[virtualItem.index] === undefined ? [] : [{ item: rows[virtualItem.index], index: virtualItem.index }]));
  }

  /** Function ref for each rendered row (needs data-index): reports the row's real height. */
  function measure(el: unknown) {
    if (enabled.value && el instanceof Element) virtualizer.value.measureElement(el);
  }

  return { windowed, style, measure, enabled };
}
