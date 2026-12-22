import params from './params'
import { matchesFormCondition, formFieldHasValue } from './form-conditions'
const {
  formErrorSingleQuotes,
  formErrorReqFields,
  formErrorReqCheck,
  formErrorMail,
  formErrorPhone,
  formErrorFileSize,
  formErrorFileSizeTotal,
  formErrorFileLength,
  formErrorAcept
} = params

export function formValid (form) {
  // Vars
  let valid = true
  const message = document.createElement('ul')
  const itemErrors = new Set()
  const optionErrors = new Set()
  form.querySelectorAll('.form__item--error').forEach(item => item.classList.remove('form__item--error'))
  form.querySelectorAll('.form__opt--error').forEach(option => option.classList.remove('form__opt--error'))

  // Functions
  const addMessage = (error, name) => {
    const nameError = name ? `: <strong>${name.replace(' *', '')}</strong>` : ''
    const itemError = `<li>${error}${nameError}</li>`
    message.innerHTML += itemError
    valid = false
  }
  const setItemStyle = (element, error) => {
    const option = element.type === 'checkbox' && element.closest('.form__opt')
    if (option && option.closest('.form__fieldset')) {
      if (error) optionErrors.add(option)
      return
    }
    const item = element.closest('.form__item')
    if (!item) return
    if (error) itemErrors.add(item)
  }
  const getInputName = input => {
    const label = input.labels?.[0]
    return input.placeholder ||
      input.dataset.placeholder ||
      label?.querySelector('.hide')?.textContent.trim() ||
      label?.textContent.trim() ||
      input.name
  }
  const getFieldsetName = fieldset => {
    const legend = fieldset.querySelector(':scope > legend')
    if (legend) return legend.textContent.trim()

    const labels = [...fieldset.querySelectorAll(':scope > label')]
      .map(label => label.textContent.trim().replace(/\s*\*$/, ''))
      .filter(Boolean)
    if (labels.length > 1 && typeof Intl.ListFormat === 'function') {
      const locale = document.documentElement.lang || 'es'
      return new Intl.ListFormat(locale, { style: 'long', type: 'disjunction' }).format(labels)
    }
    return labels.join(', ') || fieldset.name
  }
  const isInput = (input) => {
    if (input.disabled) return false
    if (input.tagName === 'FIELDSET') {
      return input.querySelector('input:checked:not(:disabled)')
    } else if (input.type === 'checkbox') {
      return input.checked
    } else if (input.type === 'file') {
      // Empty files travel as no file (form-send.js), so they do not count.
      return [...(input.closest('.form__item')?.querySelectorAll('.form__preview-input') || [])].some(file => Number(file.dataset.size) > 0)
    } else {
      return input.value
    }
  }

  // Single quotes: only Google Apps Script forms reject them.
  if (form.dataset?.prov === 'gas') form.querySelectorAll(
    '[type="text"],' +
    '[type="email"],' +
    '[type="number"],' +
    '[type="date"],' +
    '[type="time"],' +
    'textarea'
  ).forEach(input => {
    if (input.value.includes("'")) {
      setItemStyle(input, true)
      addMessage(formErrorSingleQuotes, input.placeholder)
    } else {
      setItemStyle(input, false)
    }
  })

  // Required Check and Fields
  form.querySelectorAll('[data-req], [data-req-if]').forEach(input => {
    if (input.disabled) return

    let req
    if (input.dataset.req !== undefined) {
      req = true // Data-req fields are always mandatory
    } else if (input.dataset.reqIf) {
      req = matchesFormCondition(input.dataset.reqIf, name => formFieldHasValue(form, name))
    }
    if (req && !isInput(input)) {
      let errorMessage, errorName
      if (input.tagName === 'FIELDSET') {
        errorMessage = formErrorReqCheck
        errorName = getFieldsetName(input)
      } else if (input.classList.contains('form__geo')) {
        errorMessage = formErrorReqFields
        errorName = input.name
      } else {
        errorMessage = formErrorReqFields
        errorName = getInputName(input)
      }
      setItemStyle(input, true)
      addMessage(errorMessage, errorName)
    } else {
      setItemStyle(input, false)
    }
  })

  // Mail
  form.querySelectorAll('[type="email"]').forEach(input => {
    const mailMatch = input.value.match(/@.*\./)
    if (input.value && !mailMatch) {
      setItemStyle(input, true)
      addMessage(formErrorMail, input.placeholder)
    } else if (input.value && mailMatch) {
      setItemStyle(input, false)
    }
  })

  // Telephone
  form.querySelectorAll('[type="tel"]').forEach(input => {
    const phoneMatch = input.value.match(/^\+?[0-9\s-+]{6,20}$/)
    if (input.value && !phoneMatch) {
      setItemStyle(input, true)
      addMessage(formErrorPhone, input.placeholder)
    } else if (input.value && phoneMatch) {
      setItemStyle(input, false)
    }
  })

  // Min
  // form.querySelectorAll('[type="number"][min]').forEach(input => {
  //   const minMatch = input.value >= input.min
  //   if (input.value && !minMatch) {
  //     setItemStyle(input, true)
  //     addMessage(formErrorMin.replace('{{.}}', input.min), input.placeholder)
  //   } else if (input.value && minMatch) {
  //     setItemStyle(input, false)
  //   }
  // })

  // Max
  // form.querySelectorAll('[type="number"][max]').forEach(input => {
  //   const maxMatch = input.value <= input.max
  //   if (input.value && !maxMatch) {
  //     setItemStyle(input, true)
  //     addMessage(formErrorMax.replace('{{.}}', input.max), input.placeholder)
  //   } else if (input.value && maxMatch) {
  //     setItemStyle(input, false)
  //   }
  // })

  // Size limits: GAS defaults, or the ones a Worker form declares (core/forms)
  const fileMaxBytes = Number(form.dataset?.fileMax) || 3 * 1024 * 1024
  const filesMaxBytes = Number(form.dataset?.filesMax) || 4 * 1024 * 1024
  const megabytes = bytes => String(Math.round(bytes / 1024 / 1024))
  // Size Total for formErrorFileSizeTotal
  let counterTotalSize = 0
  form.querySelectorAll('.form__file [type="file"]').forEach(input => {
    // FileSize
    let tooBig
    input.closest('.form__item').querySelectorAll('.form__preview input, .form__preview textarea').forEach(inputPreview => {
      const size = inputPreview.dataset.size
      counterTotalSize += parseInt(size)
      if (size > fileMaxBytes) {
        // setItemStyle(input, true)
        inputPreview.parentElement.style.setProperty('--text', 'var(--submit-error)')
        tooBig = true
      }
    })
    if (tooBig) {
      addMessage(formErrorFileSize.replace('{s}', megabytes(fileMaxBytes)), input.dataset.placeholder)
    }

    // File Length
    const fileMax = input.dataset.max
    const inputPreview = input.closest('.form__item').querySelector('.form__preview')
    const children = [...inputPreview.children]
      .filter(child => !child.classList.contains('form__preview-item--error-load') && !child.style[0])
    if (children.length > fileMax) {
      const errorFileLength = formErrorFileLength.replace('{s}', fileMax)
      addMessage(errorFileLength, input.dataset.placeholder)
      children.forEach((child, i) => {
        if (i + 1 > fileMax) {
          child.classList.add('form__preview-item--error')
        } else {
          child.classList.remove('form__preview-item--error')
        }
      })
    } else if (input.value) {
      children.forEach(child => {
        child.classList.remove('form__preview-item--error')
      })
    }
  })

  // FileSizeTotal
  if (counterTotalSize > filesMaxBytes) {
    addMessage(formErrorFileSizeTotal.replace('{s}', megabytes(filesMaxBytes)))
    form.classList.add('form--error-files-total-size')
  } else {
    form.classList.remove('form--error-files-total-size')
  }

  // Acept
  const accept = form.querySelector('.form__opt--consent [type="checkbox"]')
  if (!accept || !accept.checked) {
    addMessage(formErrorAcept)
    form.classList.add('form--error-consent')
  } else {
    form.classList.remove('form--error-consent')
  }

  itemErrors.forEach(item => item.classList.add('form__item--error'))
  optionErrors.forEach(option => option.classList.add('form__opt--error'))

  return { valid, message }
}
