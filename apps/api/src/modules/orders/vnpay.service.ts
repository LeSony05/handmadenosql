import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { OrderDetail } from '@handmade/shared-types';
import { loadEnvironment } from '../../config/environment.js';

const QUERY_RESPONSE_FIELDS = [
  'vnp_ResponseId', 'vnp_Command', 'vnp_ResponseCode', 'vnp_Message', 'vnp_TmnCode',
  'vnp_TxnRef', 'vnp_Amount', 'vnp_BankCode', 'vnp_PayDate', 'vnp_TransactionNo',
  'vnp_TransactionType', 'vnp_TransactionStatus', 'vnp_OrderInfo',
  'vnp_PromotionCode', 'vnp_PromotionAmount',
] as const;

function canonicalQuery(params: Record<string, string>): string {
  const query = new URLSearchParams();
  for (const key of Object.keys(params).sort()) query.append(key, params[key]!);
  return query.toString();
}

function sign(params: Record<string, string>, secret: string): Buffer {
  return createHmac('sha512', secret).update(canonicalQuery(params), 'utf8').digest();
}

export function gatewayDate(date: Date): string {
  const local = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  return local.toISOString().slice(0, 19).replace(/\D/g, '');
}

@Injectable()
export class VnpayService {
  private config() {
    const env = loadEnvironment();
    const tmnCode = env.vnpayTmnCode?.trim();
    const secret = env.vnpayHashSecret?.trim();
    const returnUrl = env.vnpayReturnUrl?.trim();
    if (!tmnCode || !secret || !returnUrl) return null;
    try {
      const url = new URL(returnUrl);
      const apiUrl = new URL(env.vnpayApiUrl);
      const queryUrl = new URL(env.vnpayQueryUrl);
      const requiresHttps = process.env.NODE_ENV === 'production' || env.vnpayEnv === 'production';
      return /^https?:$/.test(url.protocol) && apiUrl.protocol === 'https:' && queryUrl.protocol === 'https:' &&
        (!requiresHttps || url.protocol === 'https:') &&
        (env.vnpayEnv !== 'production' || !apiUrl.hostname.startsWith('sandbox.')) &&
        /^[a-zA-Z0-9]{8}$/.test(tmnCode)
        ? { tmnCode, secret, returnUrl: url.toString(), apiUrl: apiUrl.toString(), queryUrl: queryUrl.toString() }
        : null;
    } catch {
      return null;
    }
  }

  isAvailable() {
    return this.config() !== null;
  }

  checkoutUrl(order: OrderDetail, ipAddress: string): string {
    const config = this.config();
    if (!config) throw new ServiceUnavailableException('VNPAY Sandbox chưa được cấu hình');
    const createdAt = new Date(order.createdAt);
    const params = {
      vnp_Version: '2.1.0',
      vnp_Command: 'pay',
      vnp_TmnCode: config.tmnCode,
      vnp_Amount: String(order.totalVnd * 100),
      vnp_BankCode: 'VNPAYQR',
      vnp_CurrCode: 'VND',
      vnp_CreateDate: gatewayDate(createdAt),
      vnp_ExpireDate: gatewayDate(order.paymentExpiresAt ? new Date(order.paymentExpiresAt) : new Date(createdAt.getTime() + 15 * 60 * 1000)),
      vnp_IpAddr: ipAddress.replace(/^::ffff:/i, ''),
      vnp_Locale: 'vn',
      vnp_OrderInfo: `Thanh toan don hang ${order.id}`,
      vnp_OrderType: 'other',
      vnp_ReturnUrl: config.returnUrl,
      vnp_TxnRef: order.id,
    };
    return `${config.apiUrl}?${canonicalQuery(params)}&vnp_SecureHash=${sign(params, config.secret).toString('hex')}`;
  }

  verifyNotification(raw: Record<string, unknown>) {
    const config = this.config();
    const { vnp_SecureHash: hash, vnp_SecureHashType: _legacy, ...rest } = raw;
    if (!config || typeof hash !== 'string' || !/^[a-fA-F0-9]{128}$/.test(hash)) return null;
    const params: Record<string, string> = {};
    for (const [key, value] of Object.entries(rest)) {
      if (!key.startsWith('vnp_') || typeof value !== 'string') return null;
      params[key] = value;
    }
    if (!timingSafeEqual(Buffer.from(hash, 'hex'), sign(params, config.secret))) return null;
    const id = params.vnp_TxnRef;
    const amount = params.vnp_Amount;
    const transactionNo = params.vnp_TransactionNo;
    if (params.vnp_TmnCode !== config.tmnCode || !id || !/^[a-fA-F0-9]{24}$/.test(id) ||
      !amount || !/^\d{1,12}$/.test(amount) || !transactionNo || !/^\d{1,15}$/.test(transactionNo) ||
      !/^\d{2}$/.test(params.vnp_ResponseCode ?? '') || !/^\d{2}$/.test(params.vnp_TransactionStatus ?? '')) {
      return null;
    }
    return {
      id,
      amount: Number(amount),
      transactionNo,
      successful: params.vnp_ResponseCode === '00' && params.vnp_TransactionStatus === '00',
      responseCode: params.vnp_ResponseCode!,
      transactionStatus: params.vnp_TransactionStatus!,
      bankCode: params.vnp_BankCode,
      payDate: params.vnp_PayDate,
    };
  }

  async queryTransaction(order: OrderDetail, ipAddress = '127.0.0.1') {
    const config = this.config();
    if (!config) throw new ServiceUnavailableException('VNPAY chưa được cấu hình');
    const requestId = randomBytes(16).toString('hex');
    const fields = {
      vnp_RequestId: requestId,
      vnp_Version: '2.1.0',
      vnp_Command: 'querydr',
      vnp_TmnCode: config.tmnCode,
      vnp_TxnRef: order.id,
      vnp_TransactionDate: gatewayDate(new Date(order.createdAt)),
      vnp_CreateDate: gatewayDate(new Date()),
      vnp_IpAddr: ipAddress.replace(/^::ffff:/i, ''),
      vnp_OrderInfo: `Thanh toan don hang ${order.id}`,
    };
    const checksum = createHmac('sha512', config.secret).update(Object.values(fields).join('|')).digest('hex');
    const response = await fetch(config.queryUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...fields, vnp_SecureHash: checksum }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new ServiceUnavailableException('Không thể đối soát VNPAY');
    const data = await response.json() as Record<string, unknown>;
    const hash = data.vnp_SecureHash;
    if (typeof hash !== 'string' || !/^[a-fA-F0-9]{128}$/.test(hash)) throw new ServiceUnavailableException('Chữ ký đối soát VNPAY không hợp lệ');
    const signedData = QUERY_RESPONSE_FIELDS.map((key) => String(data[key] ?? '')).join('|');
    const expected = createHmac('sha512', config.secret).update(signedData).digest();
    if (!timingSafeEqual(Buffer.from(hash, 'hex'), expected) || data.vnp_TmnCode !== config.tmnCode || data.vnp_TxnRef !== order.id) {
      throw new ServiceUnavailableException('Kết quả đối soát VNPAY không hợp lệ');
    }
    if (data.vnp_Amount !== undefined && Number(data.vnp_Amount) !== order.totalVnd * 100) {
      throw new ServiceUnavailableException('Số tiền đối soát VNPAY không khớp');
    }
    const responseCode = String(data.vnp_ResponseCode ?? '');
    const transactionStatus = String(data.vnp_TransactionStatus ?? '');
    return {
      responseCode, transactionStatus,
      state: responseCode === '91' ? 'NOT_FOUND' as const : responseCode !== '00' ? 'UNKNOWN' as const :
        transactionStatus === '00' ? 'PAID' as const : transactionStatus === '01' ? 'PENDING' as const : 'FAILED' as const,
      transactionNo: String(data.vnp_TransactionNo ?? ''),
      bankCode: String(data.vnp_BankCode ?? ''),
      payDate: String(data.vnp_PayDate ?? ''),
      amount: Number(data.vnp_Amount ?? 0),
    };
  }
}
