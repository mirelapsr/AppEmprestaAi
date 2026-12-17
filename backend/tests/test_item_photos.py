"""Fotos enviadas por upload: ficam no banco e sobrevivem à perda do disco do servidor.

Em hospedagens como o Render o disco é apagado a cada deploy/reinício; a foto
não pode depender dele.
"""

from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]

# Menores arquivos válidos de cada tipo (só os bytes iniciais são conferidos).
WEBP = b"RIFF\x24\x00\x00\x00WEBPVP8 " + b"\x00" * 24
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 24


def upload(api, item_id: int, data: bytes, filename: str, content_type: str):
    return api.client.put(
        f"/items/{item_id}/photo",
        headers=api.headers,
        files={"file": (filename, data, content_type)},
    )


def test_foto_enviada_fica_no_banco_e_nao_no_disco_do_servidor(api, database):
    import psycopg

    item = api.new_item()

    response = upload(api, item["id"], WEBP, "catan.webp", "image/webp")
    assert response.status_code == 200, response.text
    photo_url = response.json()["photo_url"]
    assert photo_url.startswith("/uploads/items/") and photo_url.endswith(".webp")

    name = photo_url.rsplit("/", 1)[-1]
    with psycopg.connect(database) as conn:
        row = conn.execute(
            "SELECT item_id, content_type, data FROM item_photos WHERE name = %s", (name,)
        ).fetchone()
    assert row == (item["id"], "image/webp", WEBP)
    # Nada foi gravado no disco do servidor (que o Render apaga a cada deploy).
    assert not (BACKEND_DIR / "uploads" / "items" / name).exists()

    served = api.client.get(photo_url)
    assert served.status_code == 200
    assert served.content == WEBP
    assert served.headers["content-type"] == "image/webp"
    assert served.headers["x-content-type-options"] == "nosniff"


def test_trocar_a_foto_apaga_a_anterior(api):
    item = api.new_item()
    old_url = upload(api, item["id"], WEBP, "a.webp", "image/webp").json()["photo_url"]

    new_url = upload(api, item["id"], PNG, "b.png", "image/png").json()["photo_url"]

    assert new_url != old_url and new_url.endswith(".png")
    assert api.client.get(old_url).status_code == 404
    served = api.client.get(new_url)
    assert served.status_code == 200 and served.content == PNG


def test_remover_a_foto_ou_trocar_por_url_apaga_o_arquivo(api):
    item = api.new_item()
    url = upload(api, item["id"], WEBP, "a.webp", "image/webp").json()["photo_url"]

    assert api.ok("DELETE", f"/items/{item['id']}/photo")["photo_url"] is None
    assert api.client.get(url).status_code == 404

    url = upload(api, item["id"], WEBP, "a.webp", "image/webp").json()["photo_url"]
    body = {k: item[k] for k in ("name", "category", "description", "conservation_state", "is_set", "set_size")}
    api.ok("PUT", f"/items/{item['id']}", json={**body, "photo_url": "https://example.com/x.jpg"})
    assert api.client.get(url).status_code == 404


def test_excluir_o_objeto_apaga_a_foto(api):
    item = api.new_item()
    url = upload(api, item["id"], WEBP, "a.webp", "image/webp").json()["photo_url"]

    assert api.request("DELETE", f"/items/{item['id']}").status_code == 204
    assert api.client.get(url).status_code == 404


def test_arquivo_que_nao_e_imagem_e_recusado(api):
    item = api.new_item()

    response = upload(api, item["id"], b"<script>alert(1)</script>", "x.webp", "image/webp")

    assert response.status_code == 422
    assert api.item(item["id"])["photo_url"] is None


def test_caminho_de_foto_inexistente_ou_invalido_da_404_sem_cache(client):
    missing = client.get("/uploads/items/" + "0" * 32 + ".webp")
    assert missing.status_code == 404
    # Um 404 em cache faria o navegador mostrar "sem foto" mesmo depois de a foto voltar.
    assert missing.headers["cache-control"] == "no-store"
    assert client.get("/uploads/items/..%2F..%2Fetc%2Fpasswd").status_code == 404
