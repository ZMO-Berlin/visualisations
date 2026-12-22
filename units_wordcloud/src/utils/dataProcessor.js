/** Strips stray quote characters left over from the source texts. */
const cleanWord = word => String(word).replace(/['’‘]/g, '').trim();

/**
 * Turns a frequency file into the shape the layout and word list expect.
 *
 * Each output word carries:
 *   - `text`          cleaned label
 *   - `originalSize`  raw frequency, shown in the tooltip and word list
 *   - `size`          the same frequency, which is what the font scale reads
 *   - `rank`          1-based position by descending frequency
 *
 * `size` is passed through untouched and mapped to pixels once, by
 * `WordStyler`. d3-cloud overwrites it with that number of pixels, which is
 * why the count is kept a second time as `originalSize`.
 *
 * @param {Array<{text: string, size: number}>} words
 * @param {number} wordCount Maximum number of words to keep.
 */
export function rankWords(words, wordCount) {
    return words
        .map(word => ({ ...word, text: cleanWord(word.text) }))
        .filter(word => word.text.length > 0 && Number.isFinite(word.size))
        .sort((a, b) => b.size - a.size)
        .slice(0, wordCount)
        .map((word, index) => ({ ...word, originalSize: word.size, rank: index + 1 }));
}
