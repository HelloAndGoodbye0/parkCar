import type { FastifyReply } from 'fastify'
import type { SQLInputValue, SQLOutputValue } from 'node:sqlite'
import type { Store } from './db.ts'
import type { profile } from './common.ts'

export type Row = Record<string, SQLOutputValue>
export type Values = Record<string, SQLInputValue>
export type Query = Record<string, string | undefined>
export type Filter = [string, SQLInputValue[]]
export type Body = Record<string, unknown>
export type User = ReturnType<typeof profile>

export interface Context {
  db: Store
  user: User
  b: Body
  q: Query
  p: Record<string, string>
  now: string
  reply: FastifyReply
  info?: string
}
export type Handler = (ctx: Context) => unknown
export type WriteMethod = 'POST' | 'PUT' | 'DELETE'
export interface Routes {
  get(url: string, handler: Handler, admin?: boolean): void
  write(
    method: WriteMethod,
    url: string,
    module: string,
    action: string,
    handler: Handler,
    admin?: boolean,
  ): void
}

export interface Account {
  id: number
  username: string
  password: string
  real_name: string | null
  phone: string | null
  status: number
}
export interface Pricing {
  free_minutes: number
  first_hour_fee: number
  hourly_fee: number
  rule_type?: number
  max_daily_fee?: number | null
  night_start?: string | null
  night_end?: string | null
  night_fee?: number | null
}
export interface FeeItem {
  type: 'FREE' | 'DAY' | 'NIGHT' | 'ONCE'
  period: string | null
  desc: string
  amount: number
}
export interface OrderInput {
  area_id: number | null
  plate_no: string
  amount: number
  record_id?: number | null
  pay_type?: number
  discount?: number
  remark: string | null
}
export interface ParkingRecord {
  remark: string | null
  id: number
  plate_no: string
  space_id: number | null
  area_id: number | null
  in_time: string
  out_time: string | null
  is_member: number
}
export interface Tables {
  sys_user: Account
  sys_role: { id: number; code: string }
  parking_area: { id: number; status: number; name: string }
  parking_space: { id: number; status: number; area_id: number; space_no: string; type: number; remark: string | null }
  billing_rule: Pricing & { id: number; name: string; is_default: number; version: number }
  membership_package: { id: number; name: string; duration_days: number; price: number }
  membership_card: {
    id: number
    area_id: number | null
    plate_no: string
    status: number
    start_time: string
    end_time: string
  }
  blacklist: { id: number }
}
