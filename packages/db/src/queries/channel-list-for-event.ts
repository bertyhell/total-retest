import pg from 'pg';

export type ChannelListForEventParams = {
	websiteId: string;
	event: string;
}

export type ChannelListForEventResult = {
	id: string;
	name: string;
	kind: string;
	url_encrypted: string;
	events: string[];
	min_failures: number;
}

export async function channelListForEvent(client: pg.Client | pg.Pool | pg.PoolClient, params: ChannelListForEventParams): Promise<ChannelListForEventResult[]> {
	const sql = `
	SELECT id, name, kind, url_encrypted, events, min_failures
	FROM notification_channels
	WHERE website_id = $1 AND enabled = true AND $2 = ANY(events)
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.websiteId, params.event] })
		.then(res => res.rows.map(row => mapArrayToChannelListForEventResult(row)));
}

function mapArrayToChannelListForEventResult(data: any) {
	const result: ChannelListForEventResult = {
		id: data[0],
		name: data[1],
		kind: data[2],
		url_encrypted: data[3],
		events: data[4],
		min_failures: data[5]
	}
	return result;
}