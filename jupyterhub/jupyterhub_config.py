import os

c = get_config()

c.JupyterHub.bind_url = "http://0.0.0.0:8000"
c.JupyterHub.hub_ip = "0.0.0.0"
c.JupyterHub.admin_access = True
c.Authenticator.admin_users = {os.environ.get("JUPYTERHUB_ADMIN_USER", "admin")}

try:
    from nativeauthenticator import NativeAuthenticator
    c.JupyterHub.authenticator_class = NativeAuthenticator
    c.NativeAuthenticator.open_signup = False
except Exception:
    pass

try:
    from dockerspawner import DockerSpawner
    c.JupyterHub.spawner_class = DockerSpawner
    c.DockerSpawner.image = "jupyter/scipy-notebook:latest"
    c.DockerSpawner.network_name = "labstack_labstack"
    c.DockerSpawner.remove = True
except Exception:
    pass
