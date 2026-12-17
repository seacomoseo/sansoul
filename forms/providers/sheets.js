// Google Sheets client of one access token: only what the export needs
// (forms/sheets.js). Reads use FORMULA rendering, so a formula is never taken
// for a value; writes are sparse updateCells requests on single cells.
import { DeliveryError } from './errors.js'

const API = 'https://sheets.googleapis.com/v4/spreadsheets'
// Any of them lets the token open a sheet; drive.file only the files the
// OAuth client created or was given through the Picker.
export const SHEETS_SCOPES = Object.freeze([
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/spreadsheets'
])
export const TIMESTAMP_FORMAT = 'yyyy-mm-dd hh:mm:ss'

export function columnName (index) {
  let name = ''
  for (let n = index + 1; n; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + (n - 1) % 26) + name
  return name
}

export const quoteTab = title => `'${String(title).replace(/'/g, "''")}'`

// One cell in A1 notation (`'Tab'!C7` or `'Tab'!C7:C7`) → [tab, column, row].
export function singleCellA1 (range) {
  if (typeof range !== 'string') return null
  const match = /^('(?:[^']|'')+'|[\p{L}\p{N}_]+)!\$?([A-Za-z]+)\$?([1-9]\d*)(?::\$?([A-Za-z]+)\$?([1-9]\d*))?$/u.exec(range)
  if (!match || !Number.isSafeInteger(Number(match[3]))) return null
  if (match[4] && (match[4].toUpperCase() !== match[2].toUpperCase() || match[5] !== match[3])) return null
  const tab = match[1][0] === "'" ? match[1].slice(1, -1).replace(/''/g, "'") : match[1]
  return JSON.stringify([tab, match[2].toUpperCase(), match[3]])
}

export function sameCellA1 (actual, expected) {
  const cell = singleCellA1(actual)
  return cell !== null && cell === singleCellA1(expected)
}

const cellData = value => typeof value === 'number'
  ? { userEnteredValue: { numberValue: value }, userEnteredFormat: { numberFormat: { type: 'DATE_TIME', pattern: TIMESTAMP_FORMAT } } }
  : { userEnteredValue: { stringValue: value } }

export function createSheets ({ fetch, token, spreadsheetId, signal, onUnauthorized = () => {} }) {
  const base = `${API}/${encodeURIComponent(spreadsheetId)}`

  async function call (path, init = {}) {
    let response
    try {
      response = await fetch(base + path, {
        ...init,
        redirect: 'manual',
        signal,
        headers: { authorization: `Bearer ${token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) }
      })
    } catch {
      // A write whose answer is lost is reconciled by reading the same cells.
      throw new DeliveryError('sheet_unreachable', 'retry')
    }
    const data = await response.json().catch(() => null)
    if (response.ok && data && typeof data === 'object') return data
    if (response.status === 401) {
      onUnauthorized()
      throw new DeliveryError('sheet_unauthorized', 'retry')
    }
    if (response.status === 429 || response.status >= 500) throw new DeliveryError(`sheet_retry_${response.status}`, 'retry')
    if (response.status === 403) throw new DeliveryError('sheet_access_denied', 'hold')
    if (response.status === 404) throw new DeliveryError('sheet_not_found', 'hold')
    if (response.ok) throw new DeliveryError('sheet_unverified', 'retry')
    throw new DeliveryError(`sheet_rejected_${response.status}`, 'hold')
  }

  const values = (ranges, extra = '') => call(`/values:batchGet?valueRenderOption=FORMULA${extra}&${ranges.map(range => `ranges=${encodeURIComponent(range)}`).join('&')}`)

  return {
    // Properties of the tab with this exact title (tab id 0 is valid).
    async tab (title) {
      const data = await call('?fields=sheets(properties(sheetId%2Ctitle%2CgridProperties(rowCount%2CcolumnCount)))')
      const properties = (Array.isArray(data.sheets) ? data.sheets : []).map(sheet => sheet?.properties).find(item => item?.title === title)
      if (!properties) return null
      const rowCount = properties.gridProperties?.rowCount
      if (!Number.isSafeInteger(properties.sheetId) || properties.sheetId < 0 || !Number.isSafeInteger(rowCount) || rowCount < 1) {
        throw new DeliveryError('sheet_unverified', 'retry')
      }
      return { sheetId: properties.sheetId, title: properties.title, rowCount }
    },
    async header (title) {
      const data = await call(`/values/${encodeURIComponent(`${quoteTab(title)}!1:1`)}?valueRenderOption=FORMULA`)
      const row = data.values?.[0]
      return Array.isArray(row) ? row : []
    },
    // Last row (1 = header) with any value in the given columns.
    async lastRow (title, columns) {
      const data = await values(columns.map(([index]) => `${quoteTab(title)}!${columnName(index)}2:${columnName(index)}`), '&majorDimension=COLUMNS')
      if (!Array.isArray(data.valueRanges) || data.valueRanges.length !== columns.length) throw new DeliveryError('sheet_unverified', 'retry')
      return 1 + Math.max(0, ...data.valueRanges.map(range => Array.isArray(range?.values?.[0]) ? range.values[0].length : 0))
    },
    // Current values of single cells of one row, in the given column order.
    async read (title, columns, row) {
      const ranges = columns.map(([index]) => `${quoteTab(title)}!${columnName(index)}${row}`)
      const data = await values(ranges)
      if (!Array.isArray(data.valueRanges) || data.valueRanges.length !== ranges.length) throw new DeliveryError('sheet_unverified', 'retry')
      return data.valueRanges.map((range, i) => {
        const rows = range?.values
        if (!range || !sameCellA1(range.range, ranges[i]) || (rows !== undefined && (!Array.isArray(rows) || rows.length > 1 ||
          (rows.length === 1 && (!Array.isArray(rows[0]) || rows[0].length > 1))))) throw new DeliveryError('sheet_unverified', 'retry')
        const value = rows?.[0]?.[0] ?? ''
        if (!['string', 'number', 'boolean'].includes(typeof value)) throw new DeliveryError('sheet_unverified', 'retry')
        return value
      })
    },
    // Rows are added at the end of the grid only when the reserved row is beyond it.
    async appendRows (sheetId, length) {
      await call(':batchUpdate', { method: 'POST', body: JSON.stringify({ requests: [{ appendDimension: { sheetId, dimension: 'ROWS', length } }] }) })
    },
    // Only the given cells; empty values are skipped (the cell was checked empty).
    async write (sheetId, columns, row, payload) {
      const requests = columns.flatMap(([index], i) => {
        if (payload[i] === '') return []
        return [{
          updateCells: {
            start: { sheetId, rowIndex: row - 1, columnIndex: index },
            rows: [{ values: [cellData(payload[i])] }],
            fields: typeof payload[i] === 'number' ? 'userEnteredValue,userEnteredFormat.numberFormat' : 'userEnteredValue'
          }
        }]
      })
      if (requests.length) await call(':batchUpdate', { method: 'POST', body: JSON.stringify({ requests }) })
    }
  }
}
