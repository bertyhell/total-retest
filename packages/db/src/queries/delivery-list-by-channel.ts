import pg from 'pg';

export type DeliveryListByChannelParams = {
	channelId: string;
}

export type DeliveryListByChannelResult = {
	id: string;
	run_id: string | null;
	event: string;
	status: ('pending' | 'sent' | 'failed');
	attempts: number;
	error: string | null;
	created_at: Date;
	sent_at: Date | null;
}

export async function deliveryListByChannel(client: pg.Client | pg.Pool | pg.PoolClient, params: DeliveryListByChannelParams): Promise<DeliveryListByChannelResult[]> {
	const sql = `
	SELECT id, run_id, event, status, attempts, error, created_at, sent_at
	FROM notification_deliveries WHERE channel_id = $1 ORDER BY created_at DESC
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.channelId] })
		.then(res => res.rows.map(row => mapArrayToDeliveryListByChannelResult(row)));
}

function mapArrayToDeliveryListByChannelResult(data: any) {
	const result: DeliveryListByChannelResult = {
		id: data[0],
		run_id: data[1],
		event: data[2],
		status: data[3],
		attempts: data[4],
		error: data[5],
		created_at: new Date(data[6]),
		sent_at: data[7] != null ? new Date(data[7]) : data[7]
	}
	return result;
}