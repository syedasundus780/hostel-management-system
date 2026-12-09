pipeline {
    agent any

    options {
        timestamps()
        disableConcurrentBuilds()
    }

    stages {
        stage('Clone Code') {
            steps {
                echo 'GitHub se latest code le rahe hain...'
                checkout scm
            }
        }

        stage('Build Docker Images') {
            steps {
                echo 'Frontend aur Backend ki images ban rahi hain...'
                sh 'docker compose build'
            }
        }

        stage('Deploy Containers') {
            steps {
                echo 'Purane containers band, naye start...'
                sh 'docker compose down'
                sh 'docker compose up -d'
            }
        }

        stage('Health Check') {
            steps {
                echo 'Backend aur Frontend check kar rahe hain...'
                sh '''
                    for i in $(seq 1 24); do
                        if curl -sf http://localhost:5001/api/health > /dev/null; then
                            echo "Backend is healthy"
                            break
                        fi
                        echo "Waiting for backend... ($i/24)"
                        sleep 5
                        if [ "$i" = "24" ]; then
                            docker compose logs
                            exit 1
                        fi
                    done
                    curl -sf http://localhost:8082 > /dev/null && echo "Frontend is healthy"
                    docker ps
                '''
            }
        }
    }

    post {
        success {
            echo 'BUILD SUCCESSFUL. Hostel app yahan khulegi: http://localhost:8082'
        }
        failure {
            echo 'BUILD FAILED. Console Output check karo.'
        }
    }
}
