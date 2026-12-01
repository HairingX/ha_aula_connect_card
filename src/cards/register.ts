/**
 * Defining the cards' elements, which the Aula Connect dashboard builds its views from.
 *
 * @packageDocumentation
 */

/**
 * Defines a card's element, unless it is already defined, as when a dashboard loads the bundle
 * twice. Tells whether it defined it.
 */
export function defineCard(tag: string, element: CustomElementConstructor): boolean {
  if (customElements.get(tag)) return false;
  customElements.define(tag, element);
  return true;
}
