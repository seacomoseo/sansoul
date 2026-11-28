import { waitCSS } from './wait-css'
import { matchesFormCondition, formFieldHasValue } from './form-conditions'

const initializedForms = new WeakSet()

export function initFormShow () {
  waitCSS(() => {
    document.querySelectorAll('.form').forEach(form => {
      if (initializedForms.has(form)) return
      initializedForms.add(form)
      const refresh = () => {
        form.querySelectorAll('[data-show-if]').forEach(item => {
          const show = matchesFormCondition(item.dataset.showIf, name => formFieldHasValue(form, name))
          item.classList.toggle('form__item--show', show)
        })
        // Date and time inputs have no :placeholder-shown; CSS reads data-empty instead.
        form.querySelectorAll('input[type="date"], input[type="time"]').forEach(input => {
          input.toggleAttribute('data-empty', !input.value)
        })
        form.querySelectorAll('input[type="range"]').forEach(input => {
          const output = input.parentElement.querySelector('output')
          if (output) output.value = input.value
        })
      }
      // A click anywhere on a date or time field opens its picker, not only on the small icon.
      form.addEventListener('click', event => {
        const input = event.target.closest?.('input[type="date"], input[type="time"]')
        if (!input || input.disabled || input.readOnly || !('showPicker' in input)) return
        try { input.showPicker() } catch {}
      })
      form.addEventListener('change', refresh)
      form.addEventListener('input', refresh)
      // Native reset values are applied after its event has dispatched.
      form.addEventListener('reset', () => queueMicrotask(refresh))
      refresh()
    })
  })
}
