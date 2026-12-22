import { watch, type Ref } from 'vue';
import autoAnimate, { type AnimationController } from '@formkit/auto-animate';

/**
 * Rows slide to their new place when a list re-sorts, filters, or gains or loses an item.
 * No CSS or markup change; people who ask their device for reduced motion get none.
 * Pass `disabled` for lists that are windowed, where rows come and go while scrolling.
 */
export function useListAnimation(listEl: Ref<HTMLElement | null>, disabled?: Ref<boolean>) {
  let controller: AnimationController | null = null;

  watch(listEl, (el) => {
    controller?.disable();
    controller = null;
    if (!el) return;
    controller = autoAnimate(el, { duration: 180, easing: 'ease-out' });
    if (disabled?.value) controller.disable();
  }, { flush: 'post' });

  if (disabled) {
    watch(disabled, (off) => {
      if (off) controller?.disable();
      else controller?.enable();
    });
  }
}
