import pg from 'pg';

export type ChannelDeleteParams = {
	id: string;
}

export type ChannelDeleteResult = {
	id: string;
}

export async function channelDelete(client: pg.Client | pg.Pool | pg.PoolClient, params: ChannelDeleteParams): Promise<ChannelDeleteResult> {
	const sql = `
	DELETE FROM notification_channels WHERE id = $1 RETURNING id
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.id] })
		.then(res => mapArrayToChannelDeleteResult(res.rows[0]));
}

function mapArrayToChannelDeleteResult(data: any) {
	const result: ChannelDeleteResult = {
		id: data[0]
	}
	return result;
}