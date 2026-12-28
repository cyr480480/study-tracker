import json
import unittest
from unittest.mock import patch
import session_store as store


class Client:
    def __init__(self):
        self.client = self
        self.di_token = self.di_refresh_token = None

    def loads(self, data):
        self.di_token = json.loads(data)['di_token']
        self.di_refresh_token = 'refresh'

    def dumps(self):
        return json.dumps({'di_token': self.di_token, 'di_refresh_token': self.di_refresh_token})

    def login(self, data):
        self.loads(data)
        if self.di_token == 'expired':
            self.di_token = 'new'
        elif self.di_token in ('rejected', 'revoked'):
            raise store.GarminConnectAuthenticationError('denied')

    def _refresh_di_token(self):
        if self.di_token == 'revoked':
            raise store.GarminConnectAuthenticationError('denied')
        self.di_token = 'renewed'


class Tests(unittest.TestCase):
    def setUp(self):
        self.saved = {'sealed': ''}
        def api(creds, body=None, *, session):
            self.assertTrue(session)
            if body:
                self.saved.update(body)
                return {'saved': True}
            return self.saved
        mocks = patch.multiple(store, api=api, Garmin=lambda **kw: Client(),
                               collect=lambda day, token, client: client.di_token,
                               notify=lambda msg: None)
        mocks.start()
        self.addCleanup(mocks.stop)

    def sync(self, token):
        return store.collect_with_session(None, json.dumps({'di_token':token}), {})

    def test_rotation(self):
        self.assertEqual(self.sync('expired'), 'new')
        self.assertNotIn('di_token',self.saved['sealed'])
        with patch.object(Client,'_refresh_di_token',side_effect=AssertionError):
            self.assertEqual(self.sync('expired'), 'new')
        self.assertEqual(self.sync('replacement'), 'replacement')

    def test_retry(self):
        self.assertEqual(self.sync('rejected'),'renewed')
        self.assertNotIn('failure',self.saved)

    def test_revoked(self):
        with self.assertRaises(store.GarminConnectAuthenticationError):
            self.sync('revoked')
        self.assertTrue(self.saved['failure'])

    def test_outage(self):
        with patch.object(Client,'login',side_effect=ConnectionError), self.assertRaises(ConnectionError):
            self.sync('expired')
        self.assertNotIn('failure',self.saved)

    def test_mid_read(self):
        def rotate(day, token, client):
            client.di_token='later'
        with patch.object(store,'collect',rotate):
            self.sync('expired')
        self.assertEqual(self.sync('expired'),'later')
