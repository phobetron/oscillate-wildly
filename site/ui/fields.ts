type Field = HTMLInputElement | HTMLSelectElement;

let nextId = 0;
const errors = new WeakMap<Field, HTMLElement>();

export function setFieldError(field: Field, message: string): void {
  if (errors.get(field)?.textContent === message) return;
  clearFieldError(field);

  // Paired fields can share a single explanation without changing their labels.
  const row = field.closest('[data-field-row]');
  let error = Array.from(row?.querySelectorAll<HTMLElement>('.field-error') ?? [])
    .find(element => element.textContent === message);
  if (!error) {
    error = document.createElement('p');
    error.id = `field-error-${++nextId}`;
    error.className = 'field-error';
    error.setAttribute('role', 'alert');
    if (row) row.append(error);
    else (field.closest('label') ?? field).after(error);
    error.textContent = message;
  }

  errors.set(field, error);
  const description = field.getAttribute('aria-describedby');
  field.setAttribute('aria-describedby', description ? `${description} ${error.id}` : error.id);
  field.setAttribute('aria-invalid', 'true');
}

export function clearFieldError(field: Field): void {
  const error = errors.get(field);
  if (!error) return;
  const ids = field.getAttribute('aria-describedby')?.split(/\s+/).filter(id => id !== error.id);
  if (ids?.length) field.setAttribute('aria-describedby', ids.join(' '));
  else field.removeAttribute('aria-describedby');
  field.removeAttribute('aria-invalid');
  if (!error.parentElement?.querySelector(`[aria-describedby~="${error.id}"]`)) error.remove();
  errors.delete(field);
}
