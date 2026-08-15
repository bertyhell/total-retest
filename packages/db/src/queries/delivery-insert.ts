import pg from 'pg';

export type DeliveryInsertParams = {
	channelId: string;
	runId: string | null;
	event: string;
	status: string;
	attempts: number;
	error: string | null;
}

export type DeliveryInsertResult = {
	id: string;
	channel_id: string;
	status: ('pending' | 'sent' | 'failed');
	attempts: number;
	created_at: Date;
	sent_at: Date | null;
}

export async function deliveryInsert(client: pg.Client | pg.Pool | pg.PoolClient, params: DeliveryInsertParams): Promise<DeliveryInsertResult> {
	const sql = `
	INSERT INTO notification_deliveries (channel_id, run_id, event, status, attempts, error, sent_at)
	VALUES ($1, $2, $3, $4, $5, $6,
	        CASE WHEN $4 = 'sent' THEN now() ELSE NULL END)
	RETURNING id, channel_id, status, attempts, created_at, sent_at
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.channelId, params.runId, params.event, params.status, params.attempts, params.error] })
		.then(res => mapArrayToDeliveryInsertResult(res.rows[0]));
}

function mapArrayToDeliveryInsertResult(data: any) {
	const result: DeliveryInsertResult = {
		id: data[0],
		channel_id: data[1],
		status: data[2],
		attempts: data[3],
		created_at: new Date(data[4]),
		sent_at: data[5] != null ? new Date(data[5]) : data[5]
	}
	return result;
}